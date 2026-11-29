import { dirname, isInside, join, relative } from "../core/paths";
import { splitLines } from "../core/position";
import type { ServerAccess, ToolContext, ToolSpec } from "../core/tool-core";
import {
  isResult,
  type LspPosition,
  type LspRange,
  locate,
  type Place,
  positionArgs,
} from "./common";
import { type BriefCaller, formatBrief, splitHover } from "./format/brief";
import type { OutlineNode } from "./format/outline";
import { clip, identifierAt, lineAt, trailer } from "./format/shared";
import { hoverText } from "./hover";
import { type DocumentSymbol, type SymbolInformation, toNodes } from "./outline";
import { searchReferences } from "./ref-search";

/** LSP SymbolKind of a file or a module: a caller that is not a function. */
const FILE_KINDS = new Set([1, 2]);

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
  description: "One call for a symbol: signature, doc line, ref count and callers.",
  args: [...positionArgs],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    // Every part but the definition is optional: a failure leaves it out. A cancel stops.
    const soft = async <T>(p: Promise<T>): Promise<T | undefined> =>
      p.catch((e: unknown) => {
        if (ctx.signal.aborted) throw e;
        return undefined;
      });

    const search = await searchReferences(ctx, found, { withDeclaration: false });
    const def = search.defs[0];
    const base = {
      root: handle.root,
      symbol: found.symbol,
      at: found.at,
      moreDefs: Math.max(0, search.defs.length - 1),
      refs: search.places.length,
      files: new Set(search.places.map((p) => p.path)).size,
      notes: trailer(found.notes, search.warmingMs),
    };
    if (!def)
      return {
        text: formatBrief({ ...base, signature: "", doc: "", via: "uses", callers: [] }),
      };

    // The declaration's own file: hover and kind there, not at a call site (an import gives
    // an alias line).
    const at = await soft(ctx.server(def.path));
    if (!at) {
      const uses = firstPerFile(search.places);
      return {
        text: formatBrief({
          ...base,
          def,
          signature: "",
          doc: "",
          via: "uses",
          callers: uses,
        }),
      };
    }
    const declParams = {
      textDocument: { uri: ctx.toFileUri(at.path) },
      position: { line: def.line - 1, character: def.column - 1 },
    };
    const caps = at.handle.caps;
    const [hover, symbols, calls] = await Promise.all([
      caps.hover
        ? soft(
            at.handle.request<Parameters<typeof hoverText>[0]>(
              "textDocument/hover",
              declParams,
              ctx.signal,
            ),
          )
        : undefined,
      caps.documentSymbol
        ? soft(
            at.handle.request<(DocumentSymbol | SymbolInformation)[] | null>(
              "textDocument/documentSymbol",
              { textDocument: declParams.textDocument },
              ctx.signal,
            ),
          )
        : undefined,
      caps.callHierarchy && !(await crossProject(ctx, at, def.path, search.places))
        ? soft(incomingCalls(ctx, at, declParams))
        : undefined,
    ]);

    const lines = splitLines(at.text);
    const parts = splitHover(hover ? hoverText(hover) : "");
    // No hover: the declaration's own line.
    const signature =
      parts.signature !== "" ? parts.signature : clip(lineAt(at.text, def.line - 1), 200);
    const declName = identifierAt(lineAt(at.text, def.line - 1), def.column - 1, found.symbol);
    const kind = symbols
      ? pickKind(toNodes(symbols, lines, at.provider.outlineLabel), def, declName)
      : undefined;

    let via: "callers" | "uses" = "callers";
    let callers: BriefCaller[];
    if (calls) callers = calls;
    else {
      via = "uses";
      // All of them: the formatter shows the first few and counts the rest.
      callers = firstPerFile(search.places);
    }
    return {
      text: formatBrief({
        ...base,
        def: { path: def.path, line: def.line, column: def.column },
        kind,
        signature,
        doc: parts.doc,
        via,
        callers,
      }),
    };
  },
};

/**
 * True when the engine's call hierarchy sees one project only and a reference lies in
 * another one, so its caller list would be incomplete.
 */
async function crossProject(
  ctx: ToolContext,
  at: ServerAccess,
  declPath: string,
  places: readonly Place[],
): Promise<boolean> {
  const { handle } = at;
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

/** The first reference of each file (the list is sorted by path): the files that use the symbol. */
function firstPerFile(places: readonly Place[]): BriefCaller[] {
  const out: BriefCaller[] = [];
  for (const p of places)
    if (out[out.length - 1]?.path !== p.path) out.push({ path: p.path, line: p.line });
  return out;
}

/** Label of the symbol whose name sits at the declaration; undefined when none matches. */
function pickKind(nodes: readonly OutlineNode[], def: Place, name: string): string | undefined {
  const same = flatten(nodes).filter((n) => n.line === def.line);
  return (same.find((n) => n.name === name) ?? same[0])?.label;
}

/** Callers by call hierarchy, sorted; undefined when the symbol is not callable. */
async function incomingCalls(
  ctx: ToolContext,
  at: ServerAccess,
  params: { textDocument: { uri: string }; position: LspPosition },
): Promise<BriefCaller[] | undefined> {
  const items = await at.handle.request<CallItem[] | null>(
    "textDocument/prepareCallHierarchy",
    params,
    ctx.signal,
  );
  const item = items?.[0];
  if (!item) return undefined;
  const calls = await at.handle.request<IncomingCall[] | null>(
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
    seen.set(key, {
      path: ctx.fromFileUri(c.from.uri),
      line: pos.line + 1,
      name: FILE_KINDS.has(c.from.kind) ? "(top level)" : c.from.name,
      pos,
    });
  }
  return [...seen.values()]
    .map(({ pos: _pos, ...c }) => c)
    .sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
}
