import { bodyArg } from "../core/args";
import { unreadNote } from "../core/mentions";
import { basename, dirname, isInside, join, relative } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext, ToolSpec } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import {
  isResult,
  type Located,
  type LspPosition,
  type LspRange,
  locate,
  type Place,
  positionArgs,
  staleFiles,
  withExternal,
} from "./common";
import { enclosingNames, pickBody } from "./enclosing";
import { BRIEF_CALLERS, type BriefCaller, formatBrief, splitHover } from "./format/brief";
import { MAX_DEFINITIONS } from "./format/definition";
import type { OutlineNode } from "./format/outline";
import { clip, identifierAt, lineAt, trailer } from "./format/shared";
import { hoverText } from "./hover";
import { type DocumentSymbol, type SymbolInformation, toNodes } from "./outline";
import { placeKey, searchReferences } from "./ref-search";

/** LSP SymbolKind File and Module. */
const FILE = 1;
const MODULE = 2;

interface CallItem {
  name: string;
  kind: number;
  uri: string;
  selectionRange: LspRange;
}
interface IncomingCall {
  from: CallItem;
  fromRanges: LspRange[];
}

const byPosition = (a: LspPosition, b: LspPosition) => a.line - b.line || a.character - b.character;

function flatten(nodes: readonly OutlineNode[]): OutlineNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

export const symbolBriefTool: ToolSpec = {
  name: "symbol_brief",
  args: [...positionArgs, bodyArg],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    // Every part but the definition is optional: a failure leaves it out. A cancel or a
    // timeout stops (a stuck server would only make the brief wait again, then hide it).
    const soft = async <T>(p: Promise<T>): Promise<T | undefined> =>
      p.catch((e: unknown) => {
        if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
        return undefined;
      });

    const search = await searchReferences(ctx, found, { withDeclaration: false });
    let { places } = search;
    const def = search.defs[0];
    // The first files are shown as `uses`: send those edited on disk, then ask again (as in
    // lsp_references), so the lines are current.
    let texts = await readFirstFiles(ctx, places);
    const stale = staleFiles(found.server, places, texts);
    if (stale.length > 0) {
      for (const path of stale) await handle.sync(path);
      places = (await search.ask()).places;
      texts = await readFirstFiles(ctx, places);
    }
    const base = {
      root: ctx.base(handle.root),
      symbol: found.symbol,
      at: found.at,
      moreDefs: Math.max(0, search.defs.length - 1),
      refs: places.length,
      files: new Set(places.map((p) => p.path)).size,
      notes: trailer(
        [...found.notes, ...(search.unread ? [unreadNote(search.unread)] : [])],
        search.warmingMs,
        ctx.oneShot,
      ),
    };
    if (!def)
      return {
        text: formatBrief({ ...base, signature: "", doc: "", via: "uses", callers: [] }),
      };
    // The shown uses get their enclosing names (as in lsp_references).
    const uses = async (): Promise<BriefCaller[]> => {
      const picks = firstUsePerFile(handle, places, texts);
      const names = await enclosingNames(ctx, handle, picks.slice(0, BRIEF_CALLERS), texts);
      return picks.map((p) => {
        const name = names.get(placeKey(p));
        return { path: p.path, line: p.line, ...(name !== undefined ? { name } : {}) };
      });
    };
    // Same rule as lsp_definition: the largest symbol among the definition targets.
    const pick =
      args.body === true
        ? await pickBody(ctx, handle, search.defs.slice(0, MAX_DEFINITIONS))
        : undefined;
    // With a body, the header names the symbol whose lines are shown (another target, or an
    // overload's implementation); hover, kind and callers stay those of the first target.
    const body =
      pick?.index !== undefined
        ? {
            body: pick.body,
            def: { path: pick.place.path, line: pick.place.line, column: pick.place.column },
          }
        : pick
          ? { noBody: pick.none }
          : {};

    // Hover and kind at the declaration, not at a call site (an import gives an alias line).
    // The declaration file is opened in this server without a second readiness wait. A file
    // this server cannot hold (outside its root, another language) would start another
    // server, so then the call site is used.
    const declText = await declarationText(found, def.path, soft);
    if (declText === undefined) {
      // A library declaration (a non-file URI): the engine's label and source line.
      const ext = await withExternal(handle, def, ctx.signal);
      const hover = handle.caps.hover
        ? await soft(
            handle.request<Parameters<typeof hoverText>[0]>(
              "textDocument/hover",
              found.params,
              ctx.signal,
            ),
          )
        : undefined;
      const parts = splitHover(hover ? handle.cleanHover(hoverText(hover)) : "");
      if (parts.signature === "" && ext.text !== undefined) {
        parts.signature = clip(lineAt(ext.text, def.line - 1), 200);
      }
      return {
        text: formatBrief({
          ...base,
          def: ext.place,
          ...parts,
          via: "uses",
          callers: await uses(),
          ...body,
        }),
      };
    }

    const declParams = {
      textDocument: { uri: ctx.toFileUri(def.path) },
      position: { line: def.line - 1, character: def.column - 1 },
    };
    const caps = handle.caps;
    const [hover, symbols, calls] = await Promise.all([
      caps.hover
        ? soft(
            handle.request<Parameters<typeof hoverText>[0]>(
              "textDocument/hover",
              declParams,
              ctx.signal,
            ),
          )
        : undefined,
      caps.documentSymbol
        ? soft(
            handle.request<(DocumentSymbol | SymbolInformation)[] | null>(
              "textDocument/documentSymbol",
              { textDocument: declParams.textDocument },
              ctx.signal,
            ),
          )
        : undefined,
      caps.callHierarchy && !(await crossProject(ctx, handle, def.path, places))
        ? soft(incomingCalls(ctx, handle, declParams))
        : undefined,
    ]);

    const parts = splitHover(hover ? handle.cleanHover(hoverText(hover)) : "");
    // No hover: the declaration's own line.
    const signature =
      parts.signature !== "" ? parts.signature : clip(lineAt(declText, def.line - 1), 200);
    const declName = identifierAt(lineAt(declText, def.line - 1), def.column - 1, found.symbol);
    const kind = symbols
      ? pickKind(
          toNodes(symbols, splitLines(declText), found.server.provider.outlineLabel),
          def,
          declName,
        )
      : undefined;

    return {
      text: formatBrief({
        ...base,
        def: { path: def.path, line: def.line, column: def.column },
        kind,
        signature,
        doc: parts.doc,
        via: calls ? "callers" : "uses",
        // All of them: the formatter shows the first few and counts the rest.
        callers: calls ?? (await uses()),
        ...body,
      }),
    };
  },
};

/**
 * Text of the declaration file as this server has it, or undefined when this server cannot
 * hold the file.
 */
async function declarationText(
  found: Located,
  path: string,
  soft: <T>(p: Promise<T>) => Promise<T | undefined>,
): Promise<string | undefined> {
  const { handle, provider } = found.server;
  if (path === found.server.path) return found.server.text;
  if (!isInside(path, handle.root) || provider.languageIdFor(path) === undefined) return undefined;
  return (await soft(handle.sync(path)))?.text;
}

/** Disk text of the first `BRIEF_CALLERS` files (the ones `uses` can show). */
async function readFirstFiles(
  ctx: ToolContext,
  places: readonly Place[],
): Promise<Map<string, string>> {
  const paths = [...new Set(places.map((p) => p.path))].slice(0, BRIEF_CALLERS);
  const texts = await Promise.all(paths.map((p) => ctx.readText(p)));
  const out = new Map<string, string>();
  paths.forEach((p, i) => {
    const t = texts[i];
    if (t !== undefined) out.set(p, t);
  });
  return out;
}

/**
 * True when the engine's call hierarchy sees one project only and a reference lies in
 * another one, so its caller list would be incomplete.
 */
async function crossProject(
  ctx: ToolContext,
  handle: ServerHandle,
  declPath: string,
  places: readonly Place[],
): Promise<boolean> {
  if (!handle.callHierarchyPerProject) return false;
  const { provider, root } = handle;
  const files = [...new Set([declPath, ...places.map((p) => p.path)])].filter((p) =>
    isInside(p, root),
  );
  // Which directories hold a project marker: the ancestors of the files, up to the root.
  const dirs = new Set<string>();
  for (const f of files) {
    let d = relative(root, dirname(f));
    for (;;) {
      dirs.add(d === "." ? "" : d);
      if (d === "" || d === ".") break;
      d = d.includes("/") ? d.slice(0, d.lastIndexOf("/")) : "";
    }
  }
  const projectDirs = new Set<string>();
  await Promise.all(
    [...dirs].map(async (d) => {
      for (const m of provider.projectMarkers)
        if ((await ctx.readText(join(root, d, m))) !== undefined) projectDirs.add(d);
    }),
  );
  const key = (f: string) => provider.projectKey(relative(root, f), (d) => projectDirs.has(d));
  const home = key(declPath);
  return files.some((f) => key(f) !== home);
}

/**
 * One reference per file (the list is sorted by path): the first that is not an import line
 * when the provider can tell (`importLine`) and the file text is known, else the first.
 */
function firstUsePerFile(
  handle: ServerHandle,
  places: readonly Place[],
  texts: ReadonlyMap<string, string>,
): Place[] {
  const isImport = handle.provider.importLine;
  const byFile = new Map<string, Place[]>();
  for (const p of places) {
    const list = byFile.get(p.path);
    if (list) list.push(p);
    else byFile.set(p.path, [p]);
  }
  const out: Place[] = [];
  for (const [path, list] of byFile) {
    const text = texts.get(path);
    const lines = isImport && text !== undefined ? splitLines(text) : undefined;
    const pick = (lines && list.find((p) => !isImport?.(lines, p.line - 1))) ?? (list[0] as Place);
    out.push(pick);
  }
  return out;
}

/** Label of the symbol whose name sits at the declaration; undefined when none matches. */
function pickKind(nodes: readonly OutlineNode[], def: Place, name: string): string | undefined {
  return flatten(nodes).find((n) => n.line === def.line && n.name === name)?.label;
}

/** Callers by call hierarchy, sorted; undefined when the symbol is not callable. */
async function incomingCalls(
  ctx: ToolContext,
  handle: ServerHandle,
  params: { textDocument: { uri: string }; position: LspPosition },
): Promise<BriefCaller[] | undefined> {
  const items = await handle.request<CallItem[] | null>(
    "textDocument/prepareCallHierarchy",
    params,
    ctx.signal,
  );
  const item = items?.[0];
  if (!item) return undefined;
  const calls = await handle.request<IncomingCall[] | null>(
    "callHierarchy/incomingCalls",
    { item },
    ctx.signal,
  );
  const seen = new Map<string, BriefCaller & { pos: LspPosition }>();
  for (const c of calls ?? []) {
    const key = `${c.from.uri}:${c.from.selectionRange.start.line}:${c.from.selectionRange.start.character}`;
    const first = [...c.fromRanges.map((r) => r.start)].sort(byPosition)[0];
    const pos = first ?? c.from.selectionRange.start;
    const old = seen.get(key);
    if (old && byPosition(old.pos, pos) <= 0) continue;
    let path: string;
    try {
      path = ctx.fromFileUri(c.from.uri);
    } catch {
      path = c.from.uri; // not a file: URI, shown as is
    }
    seen.set(key, { path, line: pos.line + 1, name: callerName(c.from, path), pos });
  }
  return [...seen.values()]
    .map(({ pos: _pos, ...c }) => c)
    .sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
}

/**
 * Servers name a module-level caller by the file (its name or its path) or by a placeholder
 * in angle brackets; such a caller is `(top level)`. A namespace keeps its name.
 */
function callerName(item: CallItem, path: string): string {
  const fileLike = item.name === path || item.name === basename(path) || /^<.*>$/.test(item.name);
  return item.kind === FILE || (item.kind === MODULE && fileLike) ? "(top level)" : item.name;
}
