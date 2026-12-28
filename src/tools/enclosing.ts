import { isInside } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import type { OutlineTestCall, StructureNode } from "../providers/types";
import {
  type DocumentSymbol,
  type LspPosition,
  type LspRange,
  type Place,
  placeKey,
  type SymbolInformation,
} from "./common";
import type { Body } from "./format/body";
import type { OutlineNode } from "./format/outline";
import { HAS_LOCALS, SYMBOL_KINDS, toNodes } from "./outline";
import { type RangeChain, rangesAt } from "./ranges";
import { isTestFile } from "./test-calls";

export type RawSymbol = DocumentSymbol | SymbolInformation;

export interface FileSymbols {
  /** Text the server has for the file. */
  text: string;
  raw: readonly RawSymbol[];
}

/**
 * What `ask` finds out about a file, borrowed in this server without a readiness wait: a file
 * that was not open is closed again, so a look at many files neither fills the open-file limit
 * nor closes the call's own documents. Undefined when the file is not one this server holds, or
 * the request fails. A cancel and a timeout throw: a stuck server would make every next file
 * wait the whole timeout again.
 */
async function borrowed<T>(
  ctx: ToolContext,
  handle: ServerHandle,
  path: string,
  ask: (uri: string, text: string) => Promise<T>,
): Promise<T | undefined> {
  if (!holds(handle, path)) return undefined;
  try {
    const { doc, release } = await handle.borrow(path);
    try {
      return await ask(ctx.toFileUri(path), doc.text);
    } finally {
      // A failed close (a server that just died) does not spoil the answer.
      await release().catch(() => {});
    }
  } catch (e) {
    if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
    return undefined;
  }
}

/** Symbols of a file (see `borrowed`); undefined also when the server has no documentSymbol. */
export async function fileSymbols(
  ctx: ToolContext,
  handle: ServerHandle,
  path: string,
): Promise<FileSymbols | undefined> {
  if (!handle.caps.documentSymbol) return undefined;
  return borrowed(ctx, handle, path, async (uri, text) => {
    const raw = await handle.request<RawSymbol[] | null>(
      "textDocument/documentSymbol",
      { textDocument: { uri } },
      ctx.signal,
    );
    return { text, raw: raw ?? [] };
  });
}

/**
 * The server's ranges around the places, keyed by `placeKey`, one request per file; a place
 * without an answer has none. A timeout ends the looks.
 */
export async function placeRanges(
  ctx: ToolContext,
  handle: ServerHandle,
  places: readonly Place[],
): Promise<Map<string, RangeChain>> {
  const out = new Map<string, RangeChain>();
  if (!handle.caps.selectionRange) return out;
  await untilTimeout(ctx, new Set(places.map((p) => p.path)), async (path) => {
    const here = places.filter((p) => p.path === path);
    const at = here.map((p) => ({ line: p.line - 1, character: p.column - 1 }));
    const chains = await borrowed(ctx, handle, path, (uri) => rangesAt(ctx, handle, uri, at));
    for (const [i, p] of here.entries()) out.set(placeKey(p), chains?.[i]);
  });
  return out;
}

/**
 * The test calls of the files (see `borrowed`), in source order, one request per file. A file
 * with no answer, or without the ranges of a possible call, is missing. A timeout ends the looks.
 */
export async function testCallsOf(
  ctx: ToolContext,
  handle: ServerHandle,
  paths: Iterable<string>,
): Promise<Map<string, OutlineTestCall[]>> {
  const out = new Map<string, OutlineTestCall[]>();
  const { provider, root } = handle;
  const rules = provider.outlineTestCalls;
  await untilTimeout(ctx, paths, async (path) => {
    const calls = await borrowed(ctx, handle, path, async (uri, text) => {
      const lines = splitLines(text);
      const at = rules?.find(lines) ?? [];
      const chains = await rangesAt(ctx, handle, uri, at);
      if (chains.includes(undefined)) return undefined;
      const places = at.map((p, i) => ({ at: p, ranges: chains[i] }));
      return rules?.read(lines, places, isTestFile(provider, root, path)) ?? [];
    });
    if (calls) out.set(path, calls);
  });
  return out;
}

/** Runs `look` over the items; a timeout ends the looks (what was found stays), a cancel throws. */
async function untilTimeout<T>(
  ctx: ToolContext,
  items: Iterable<T>,
  look: (item: T) => Promise<void>,
): Promise<void> {
  try {
    for (const item of items) await look(item);
  } catch (e) {
    if (ctx.signal.aborted || !(e instanceof RequestTimeoutError)) throw e;
  }
}

/** True when `path` is a workspace file of this server's language. */
function holds(handle: ServerHandle, path: string): boolean {
  return isInside(path, handle.root) && handle.provider.languageIdFor(path) !== undefined;
}

/** Letters, digits, `_`, `$`, `#`; dotted for a flat answer's `Container.name`. */
const PLAIN = /^[\p{L}\p{N}_$#]+(?:\.[\p{L}\p{N}_$#]+)*$/u;
/** A name with its parameter types, as some servers send it: `total(List<Shape>)`. */
const WITH_PARAMS = /^([\p{L}\p{N}_$#]+)\([^'"`]*\)$/u;

const callable = (n: OutlineNode) => HAS_LOCALS.has(n.label);

function better(n: OutlineNode, than: OutlineNode): boolean {
  if (callable(n) !== callable(than)) return callable(n);
  return n.endLine - n.startLine < than.endLine - than.startLine;
}

/** The plain name of a node, or undefined when it has none. */
function plainName(n: OutlineNode): string | undefined {
  const name = WITH_PARAMS.exec(n.name)?.[1] ?? n.name;
  return PLAIN.test(name) ? name : undefined;
}

/**
 * Enclosing name of a 1-based line: the deepest outline node whose range holds it, skipping
 * names that are not plain identifiers (`describe('x') callback`, `<function>`). A name
 * declared more than once in the file is qualified by its containers (`Context.invoke`).
 */
export function enclosingNamer(
  nodes: readonly OutlineNode[],
): (line: number) => string | undefined {
  const counts = new Map<string, number>();
  const count = (ns: readonly OutlineNode[]) => {
    for (const n of ns) {
      const name = plainName(n);
      if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
      count(n.children);
    }
  };
  count(nodes);
  return (line) => {
    const chain: OutlineNode[] = [];
    let level = nodes;
    for (;;) {
      // Siblings may overlap: a flat answer lists nested symbols side by side, and a server may
      // list an attribute set inside a method beside that method. A callable wins, then the
      // smallest range.
      let best: OutlineNode | undefined;
      for (const n of level)
        if (n.startLine <= line && line <= n.endLine && (!best || better(n, best))) best = n;
      if (!best) break;
      chain.push(best);
      level = best.children;
    }
    // In a body only a function names a use, not a kept local (a hook's state).
    const named = chain.flatMap((n, i) =>
      !callable(n) && chain.slice(0, i).some(callable) ? [] : (plainName(n) ?? []),
    );
    const own = named.at(-1);
    if (own === undefined) return undefined;
    return (counts.get(own) ?? 0) > 1 ? named.join(".") : own;
  };
}

/**
 * Enclosing names of the places, keyed by `placeKey`. Places on import lines get none, and a
 * file whose places are all on import lines is not asked for symbols. A failed symbols request
 * leaves that file's names out.
 */
export async function enclosingNames(
  ctx: ToolContext,
  handle: ServerHandle,
  places: readonly Place[],
  texts: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const isImport = handle.provider.importLine;
  const byFile = new Map<string, Place[]>();
  for (const p of places) {
    if (p.external || !holds(handle, p.path)) continue;
    const text = texts.get(p.path);
    if (isImport && text !== undefined && isImport(splitLines(text), p.line - 1)) continue;
    const list = byFile.get(p.path);
    if (list) list.push(p);
    else byFile.set(p.path, [p]);
  }
  const out = new Map<string, string>();
  // One file at a time: each borrowed file is closed before the next one is opened.
  await untilTimeout(ctx, byFile, async ([path, list]) => {
    const syms = await fileSymbols(ctx, handle, path);
    if (!syms) return;
    const nameOf = enclosingNamer(toNodes(syms.raw, splitLines(syms.text), handle.provider));
    for (const p of list) {
      const name = nameOf(p.line);
      if (name !== undefined) out.set(placeKey(p), name);
    }
  });
  return out;
}

/** True when the range holds the place; its end counts too. */
export const holdsPos = (r: LspRange, p: LspPosition) =>
  (r.start.line < p.line || (r.start.line === p.line && r.start.character <= p.character)) &&
  (p.line < r.end.line || (p.line === r.end.line && p.character <= r.end.character));

const span = (r: LspRange) => r.end.line - r.start.line;

/**
 * The symbol at a 0-based position: the deepest symbol (any depth) whose name range holds it;
 * for a flat answer, the smallest range that holds it. A one-line symbol whose siblings have
 * the same name and kind (an overload signature, when the server lists each one) gives the
 * largest of them: the implementation, with `at` its name's position (unless `overloads` is
 * false: then the symbol itself).
 */
export function symbolAt(
  raw: readonly RawSymbol[],
  pos: LspPosition,
  overloads = true,
): { range: LspRange; members: boolean; at?: LspPosition; name?: string } | undefined {
  let flat: LspRange | undefined;
  let best: { sym: DocumentSymbol; siblings: readonly RawSymbol[]; depth: number } | undefined;
  const walk = (list: readonly RawSymbol[], depth: number) => {
    for (const s of list) {
      if ("location" in s) {
        const r = s.location.range;
        if (holdsPos(r, pos) && (!flat || span(r) < span(flat))) flat = r;
        continue;
      }
      if (holdsPos(s.selectionRange, pos) && (!best || depth > best.depth))
        best = { sym: s, siblings: list, depth };
      walk(s.children ?? [], depth + 1);
    }
  };
  walk(raw, 0);
  if (!best) return flat && { range: flat, members: false };
  let sym = best.sym;
  if (overloads && span(rangeOf(sym)) === 0)
    for (const o of best.siblings)
      if (
        !("location" in o) &&
        o.name === sym.name &&
        o.kind === sym.kind &&
        span(rangeOf(o)) > span(rangeOf(sym))
      )
        sym = o;
  const label = SYMBOL_KINDS[sym.kind] ?? "symbol";
  return {
    range: rangeOf(sym),
    members: (sym.children ?? []).length > 0 && !HAS_LOCALS.has(label),
    ...(sym !== best.sym ? { at: sym.selectionRange.start, name: sym.name } : {}),
  };
}

const rangeOf = (s: DocumentSymbol): LspRange => s.range ?? s.selectionRange;

export type BodyPick =
  { index: number; body: Body; place: Place } | { index?: undefined; none: "symbol" | "library" };

/**
 * The body to print among the targets: the one whose symbol has the most lines (an
 * implementation over overload signatures); ties go to the first. `place` is where that
 * symbol is: the target, or the implementation's name when an overload signature gave way to
 * it, so a header with `place` names the symbol whose lines are shown. When none has a
 * symbol, says why: every target is outside the workspace (`library`), or the server has none
 * (or is not the server of that file). A timeout ends the looks.
 */
export async function pickBody(
  ctx: ToolContext,
  handle: ServerHandle,
  targets: readonly Place[],
): Promise<BodyPick> {
  const cache = new Map<string, Promise<FileSymbols | undefined>>();
  const symbolsOf = (path: string) => {
    let p = cache.get(path);
    if (!p) {
      p = fileSymbols(ctx, handle, path);
      cache.set(path, p);
    }
    return p;
  };
  let pick: { index: number; body: Body; place: Place; swapped: boolean } | undefined;
  let local = false;
  await untilTimeout(ctx, targets.entries(), async ([index, t]) => {
    if (t.external || !isInside(t.path, handle.root)) return;
    local = true;
    if (!holds(handle, t.path)) return;
    const syms = await symbolsOf(t.path);
    if (!syms) return;
    const sym = symbolAt(syms.raw, { line: t.line - 1, character: t.column - 1 });
    if (!sym) return;
    const startLine = sym.range.start.line + 1;
    const endLine = Math.max(startLine, sym.range.end.line + 1);
    const swapped = sym.at !== undefined;
    if (pick) {
      const size = endLine - startLine;
      const best = pick.body.endLine - pick.body.startLine;
      // On a tie, a target that is the implementation itself wins over a signature that
      // gave way to it, so the signature row keeps its one-line form.
      if (size < best || (size === best && (swapped || !pick.swapped))) return;
    }
    const lines = splitLines(syms.text);
    pick = {
      index,
      swapped,
      place: sym.at ? { ...t, ...nameAt(lines, sym.at, sym.name ?? "") } : t,
      body: {
        startLine,
        endLine,
        lines: lines.slice(startLine - 1, endLine),
        members: sym.members,
      },
    };
  });
  if (pick) return { index: pick.index, body: pick.body, place: pick.place };
  return { none: local ? "symbol" : "library" };
}

/**
 * For each target, the 1-based lines of its own symbol (the rule of `symbolAt`, an overload
 * signature kept as itself), or undefined when it has none. A timeout ends the looks.
 */
export async function symbolSpans(
  ctx: ToolContext,
  handle: ServerHandle,
  targets: readonly Place[],
): Promise<({ startLine: number; endLine: number } | undefined)[]> {
  const out: ({ startLine: number; endLine: number } | undefined)[] = targets.map(() => undefined);
  const cache = new Map<string, FileSymbols | undefined>();
  await untilTimeout(ctx, targets.entries(), async ([index, t]) => {
    if (t.external || !holds(handle, t.path)) return;
    if (!cache.has(t.path)) cache.set(t.path, await fileSymbols(ctx, handle, t.path));
    const syms = cache.get(t.path);
    const sym = syms && symbolAt(syms.raw, { line: t.line - 1, character: t.column - 1 }, false);
    if (!sym) return;
    const startLine = sym.range.start.line + 1;
    out[index] = { startLine, endLine: Math.max(startLine, sym.range.end.line + 1) };
  });
  return out;
}

/**
 * 1-based place of `name` on the line of `start`, at or after it (some servers start the name
 * range at the declaration's first column); `start` itself when the name is not there.
 */
function nameAt(
  lines: readonly string[],
  start: LspPosition,
  name: string,
): { line: number; column: number } {
  const text = lines[start.line] ?? "";
  let i = name === "" ? -1 : text.indexOf(name, start.character);
  const ident = /[\p{L}\p{N}_$]/u;
  while (i >= 0 && (ident.test(text[i - 1] ?? "") || ident.test(text[i + name.length] ?? "")))
    i = text.indexOf(name, i + 1);
  return { line: start.line + 1, column: (i >= 0 ? i : start.character) + 1 };
}

/**
 * The smallest entry of groot's own parse that holds a 1-based line, as a body: for a place in
 * a file that only a structure provider reads (a CSS rule). Undefined for any other file, a
 * file the guards refuse, or a line outside every entry.
 */
export async function structureBody(
  ctx: ToolContext,
  path: string,
  line: number,
): Promise<Body | undefined> {
  const parsed = await ctx.structure(path).catch(() => undefined);
  if (!parsed || !("outline" in parsed)) return undefined;
  let best: StructureNode | undefined;
  const walk = (nodes: readonly StructureNode[]) => {
    for (const n of nodes) {
      if (n.startLine > line || n.endLine < line) continue;
      if (!best || n.endLine - n.startLine <= best.endLine - best.startLine) best = n;
      walk(n.children);
    }
  };
  walk(parsed.outline.places ?? parsed.outline.nodes);
  if (!best) return undefined;
  const { startLine, endLine } = best;
  const lines = splitLines(parsed.text).slice(startLine - 1, endLine);
  return { startLine, endLine, lines, members: false };
}

/** Labels of members: a member of a local value can still be reached from outside its file. */
const MEMBER_LABELS = new Set(["property", "field", "method", "constructor", "member", "key"]);

/**
 * True when the symbol `name` declared at `def` cannot be used outside its file, so no other
 * file can hold a reference to it: the server lists it directly in the body of a function,
 * method or constructor (a local variable, function or class), and not as a member. False when
 * unsure: a parameter (servers do not list them), several symbols of that name on the line,
 * a failed or timed-out request.
 */
export async function fileLocal(
  ctx: ToolContext,
  handle: ServerHandle,
  name: string,
  def: Place | undefined,
): Promise<boolean> {
  if (!def || def.external) return false;
  const syms = await fileSymbols(ctx, handle, def.path).catch((e: unknown) => {
    if (ctx.signal.aborted) throw e;
    return undefined;
  });
  if (!syms) return false;
  let found = 0;
  let local = false;
  const walk = (ns: readonly OutlineNode[], inBody: boolean) => {
    for (const n of ns) {
      if (n.line === def.line && n.name === name) {
        found++;
        local = inBody && !MEMBER_LABELS.has(n.label);
      }
      walk(n.children, callable(n));
    }
  };
  walk(toNodes(syms.raw, splitLines(syms.text), handle.provider, true), false);
  return found === 1 && local;
}
