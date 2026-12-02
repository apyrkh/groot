import { positionArgs } from "../core/args";
import { isInside, relative } from "../core/paths";
import { isIdent, type ResolvedPosition } from "../core/position";
import type { ServerAccess, ToolContext, ToolResult } from "../core/tool-core";
import type { ServerHandle } from "../lsp/server-handle";
import { identifierAt, lineAt } from "./format/shared";

export { positionArgs };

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

export function toPlace(ctx: ToolContext, loc: LspLocation | LspLocationLink): Place {
  const link = "targetUri" in loc;
  const range = link ? loc.targetSelectionRange : loc.range;
  const uri = link ? loc.targetUri : loc.uri;
  let path: string;
  let external = false;
  try {
    path = ctx.fromFileUri(uri);
  } catch {
    path = uri; // not a file: URI (zip, untitled, a library): see `withExternal`
    external = true;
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

/** resolve → sync for a position tool. Returns an error result when resolution fails. */
export async function locate(
  ctx: ToolContext,
  args: Record<string, unknown>,
): Promise<Located | ToolResult> {
  const server = await ctx.server(args.file as string);
  const res = server.locate({
    line: args.line as number,
    ...(args.symbol !== undefined ? { symbol: args.symbol as string } : {}),
    ...(args.column !== undefined ? { column: args.column as number } : {}),
    ...(args.occurrence !== undefined ? { occurrence: args.occurrence as number } : {}),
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

/**
 * A place in a non-file URI, made readable by the engine (`EngineSetup.externalSource`): the
 * engine's label instead of the URI, and the text for its source line. Unchanged when the
 * engine cannot read it.
 */
export async function withExternal(
  handle: ServerHandle,
  place: Place,
  signal: AbortSignal,
): Promise<{ place: Place; text?: string }> {
  if (!place.external) return { place };
  const ext = await handle.externalSource(place.path, signal);
  return ext ? { place: { ...place, path: ext.label }, text: ext.text } : { place };
}
