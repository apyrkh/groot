import { bodyArg } from "../core/args";
import { unreadNote } from "../core/mentions";
import { gapNotes } from "../core/notes";
import { basename, dirname, isInside, join, relative } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext, ToolSpec } from "../core/tool-core";
import type { ServerHandle } from "../lsp/server-handle";
import {
  type DocumentSymbol,
  isResult,
  type Located,
  type LspPosition,
  type LspRange,
  locate,
  type Place,
  placeKey,
  positionArgs,
  sendEdited,
  staleFiles,
  type SymbolInformation,
} from "./common";
import { enclosingNames, pickBody, testCallsOf } from "./enclosing";
import { BRIEF_CALLERS, type BriefCaller, formatBrief, splitHover } from "./format/brief";
import { MAX_DEFINITIONS } from "./format/definition";
import type { OutlineNode } from "./format/outline";
import { clip, displayPath, identifierAt, lineAt } from "./format/shared";
import { hoverText } from "./hover";
import { toNodes } from "./outline";
import { searchReferences, softError, twinArg, twinPosition } from "./ref-search";
import { isTestFile } from "./test-calls";
import { testAround } from "./test-references";

/** LSP SymbolKind File and Module. */
const FILE = 1;
const MODULE = 2;
/** Characters of a test title in the line of callers. */
const TEST_NAME_MAX = 50;
/** Files read at once. */
const READ_BATCH = 64;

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
  name: "brief",
  args: [...positionArgs, bodyArg, twinArg],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    // Every part but the definition is optional: a failure leaves it out. A cancel or a
    // timeout stops (a stuck server would only make the brief wait again, then hide it).
    const soft = async <T>(p: Promise<T>): Promise<T | undefined> =>
      p.catch((e: unknown) => softError(ctx, e));

    const search = await searchReferences(ctx, found, {
      withDeclaration: false,
      twin: await twinPosition(ctx, found, args),
    });
    let { places } = search;
    const def = search.defs[0];
    // The first files are shown as `uses`: send those edited on disk, then ask again (as in
    // refs), so the lines are current.
    let texts = await readFirstFiles(ctx, places);
    const stale = await staleFiles(ctx, found.server, places, texts);
    if (stale.length > 0) {
      await sendEdited(ctx, found, stale);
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
      notes: [
        ...found.notes,
        ...(search.unread
          ? [unreadNote(search.unread, (p) => displayPath(ctx.base(handle.root), p))]
          : []),
        ...gapNotes(search.gaps, (p) => displayPath(ctx.base(handle.root), p)),
      ],
    };
    // The shown uses get their enclosing names (as in refs).
    const uses = async (): Promise<BriefCaller[]> => {
      const picks = firstUsePerFile(handle, places, texts);
      const shown = picks.slice(0, BRIEF_CALLERS);
      const names = await enclosingNames(ctx, handle, shown, texts);
      const tests = await testNames(
        ctx,
        handle,
        shown.filter((p) => !names.has(placeKey(p))),
      );
      return picks.map((p) => {
        const name = names.get(placeKey(p)) ?? tests.get(placeKey(p))?.name;
        return { path: p.path, line: p.line, ...(name !== undefined ? { name } : {}) };
      });
    };
    if (!def) {
      const noAnswer = search.gaps.lost.includes("the definition");
      const callers = noAnswer ? await uses() : [];
      return {
        text: formatBrief({ ...base, noAnswer, signature: "", doc: "", via: "uses", callers }),
      };
    }
    // Same rule as def: the largest symbol among the definition targets.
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
      const hover = handle.caps.hover
        ? await soft(
            handle.request<Parameters<typeof hoverText>[0]>(
              "textDocument/hover",
              found.params,
              ctx.signal,
            ),
          )
        : undefined;
      const parts = splitHover(hover ? hoverText(hover) : "");
      return {
        text: formatBrief({
          ...base,
          def,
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

    const parts = splitHover(hover ? hoverText(hover) : "");
    // No hover: the declaration's own line.
    const signature =
      parts.signature !== "" ? parts.signature : clip(lineAt(declText, def.line - 1), 200);
    const declName = identifierAt(lineAt(declText, def.line - 1), def.column - 1, found.symbol);
    const nodes = symbols
      ? flatten(toNodes(symbols, splitLines(declText), found.server.provider))
      : [];
    const kind = nodes.find((n) => n.line === def.line && n.name === declName)?.label;
    // The server counts the other declarations (overloads) as references.
    const declared = new Set(nodes.flatMap((n) => (n.name === declName ? [n.line] : [])));
    const used = places.filter((p) => p.path !== def.path || !declared.has(p.line));

    return {
      text: formatBrief({
        ...base,
        def: { path: def.path, line: def.line, column: def.column },
        kind,
        signature,
        doc: parts.doc,
        // All of them: the formatter shows the first few and counts the rest.
        ...(calls
          ? {
              via: "callers",
              callers: await callersInTests(ctx, handle, calls),
              others: await otherUses(ctx, handle, used, calls),
            }
          : { via: "uses", callers: await uses() }),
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

/** One caller, with the start of each of its calls, in order. */
interface Caller {
  path: string;
  /** Undefined for calls outside every function. */
  name: string | undefined;
  calls: LspPosition[];
}

/** Callers by call hierarchy; undefined when the symbol is not callable. */
async function incomingCalls(
  ctx: ToolContext,
  handle: ServerHandle,
  params: { textDocument: { uri: string }; position: LspPosition },
): Promise<Caller[] | undefined> {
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
  const seen = new Map<string, Caller>();
  for (const { from, fromRanges } of calls ?? []) {
    const { start } = from.selectionRange;
    const key = `${from.uri}:${start.line}:${start.character}`;
    let path: string;
    try {
      path = ctx.fromFileUri(from.uri);
    } catch {
      path = from.uri; // not a file: URI, shown as is
    }
    const caller = seen.get(key) ?? { path, name: callerName(from, path), calls: [] };
    caller.calls.push(...(fromRanges.length > 0 ? fromRanges.map((r) => r.start) : [start]));
    caller.calls.sort(byPosition);
    seen.set(key, caller);
  }
  return [...seen.values()];
}

const TOP_LEVEL = "(top level)";
const placeIn = (path: string, p: LspPosition): Place => ({
  path,
  line: p.line + 1,
  column: p.character + 1,
});

/**
 * The callers in order, each at its first call. Calls outside every function are one caller for
 * each file, with the test of the first call; only the files that the answer can show are asked.
 */
async function callersInTests(
  ctx: ToolContext,
  handle: ServerHandle,
  callers: readonly Caller[],
): Promise<BriefCaller[]> {
  const first = ({ calls }: Caller) => calls[0] as LspPosition;
  const sorted = [...callers].sort((a, b) =>
    a.path === b.path ? byPosition(first(a), first(b)) : a.path < b.path ? -1 : 1,
  );
  const placesOf = (c: Caller) => c.calls.map((p) => placeIn(c.path, p));
  const top = sorted.slice(0, BRIEF_CALLERS).filter((c) => c.name === undefined);
  const tests = await testNames(ctx, handle, top.flatMap(placesOf));
  return sorted.map((c) => {
    const around = placesOf(c).map((p) => tests.get(placeKey(p)));
    const own = around[0];
    // By line: tests in two groups can have one title. A call beside the tests is undefined here.
    const more = new Set(around.flatMap((t) => (t && t.line !== own?.line ? [t.line] : []))).size;
    const inTests = more > 0 ? ` +${more} test${more === 1 ? "" : "s"}` : "";
    return {
      path: c.path,
      line: first(c).line + 1,
      name: c.name ?? `${own?.name ?? TOP_LEVEL}${inTests}`,
    };
  });
}

/** The tests around places in test files, by `placeKey`: the cut name, and the first line. */
async function testNames(
  ctx: ToolContext,
  handle: ServerHandle,
  places: readonly Place[],
): Promise<Map<string, { name: string; line: number }>> {
  const out = new Map<string, { name: string; line: number }>();
  const inTests = places.filter((p) => isTestFile(handle.provider, handle.root, p.path));
  if (inTests.length === 0) return out;
  const calls = await testCallsOf(ctx, handle, new Set(inTests.map((p) => p.path)));
  for (const p of inTests) {
    const test = testAround(calls.get(p.path) ?? [], p);
    if (test) out.set(placeKey(p), { name: clip(test.name, TEST_NAME_MAX), line: test.startLine });
  }
  return out;
}

/** The lines with references and no call: a function given as an argument, a type. */
async function otherUses(
  ctx: ToolContext,
  handle: ServerHandle,
  places: readonly Place[],
  callers: readonly Caller[],
): Promise<Place[]> {
  // By line, as they are printed: a line with a call is one the agent reads anyway.
  const seen = new Set(callers.flatMap((c) => c.calls.map((p) => `${c.path}:${p.line + 1}`)));
  const rest = places.filter((p) => {
    const line = `${p.path}:${p.line}`;
    return !seen.has(line) && seen.add(line);
  });
  const paths = [...new Set(rest.map((p) => p.path))];
  const lines = new Map<string, readonly string[]>();
  for (let i = 0; i < paths.length; i += READ_BATCH)
    await Promise.all(
      paths.slice(i, i + READ_BATCH).map(async (path) => {
        lines.set(path, splitLines((await ctx.readText(path)) ?? ""));
      }),
    );
  const { importLine, closesElement } = handle.provider;
  return rest.filter((p) => {
    const own = lines.get(p.path) ?? [];
    const before = (own[p.line - 1] ?? "").slice(0, p.column - 1);
    return !importLine?.(own, p.line - 1) && !closesElement?.(before);
  });
}

/**
 * Servers name a module-level caller by the file (its name or its path) or by a placeholder
 * in angle brackets; such a caller has no name here. A namespace keeps its name.
 */
function callerName(item: CallItem, path: string): string | undefined {
  const fileLike = item.name === path || item.name === basename(path) || /^<.*>$/.test(item.name);
  return item.kind === FILE || (item.kind === MODULE && fileLike) ? undefined : item.name;
}
