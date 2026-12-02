import { isInside } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import type { ServerHandle } from "../lsp/server-handle";
import type { LspPosition, LspRange, Place } from "./common";
import type { Body } from "./format/body";
import type { OutlineNode } from "./format/outline";
import {
  type DocumentSymbol,
  HAS_LOCALS,
  SYMBOL_KINDS,
  type SymbolInformation,
  toNodes,
} from "./outline";
import { placeKey } from "./ref-search";

export type RawSymbol = DocumentSymbol | SymbolInformation;

export interface FileSymbols {
  /** Text the server has for the file. */
  text: string;
  raw: readonly RawSymbol[];
}

/**
 * Symbols of a file, borrowed in this server without a readiness wait (documentSymbol needs only
 * the file): a file that was not open is closed again, so a look at many files neither fills
 * the open-file limit nor closes the call's own documents. Undefined when the server has no
 * documentSymbol, the file is not one this server holds, or the request fails or times out. A
 * cancel throws.
 */
export async function fileSymbols(
  ctx: ToolContext,
  handle: ServerHandle,
  path: string,
): Promise<FileSymbols | undefined> {
  if (!holds(handle, path) || !handle.caps.documentSymbol) return undefined;
  try {
    const { doc, release } = await handle.borrow(path);
    try {
      const raw = await handle.request<RawSymbol[] | null>(
        "textDocument/documentSymbol",
        { textDocument: { uri: ctx.toFileUri(path) } },
        ctx.signal,
      );
      return { text: doc.text, raw: raw ?? [] };
    } finally {
      await release();
    }
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    return undefined;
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
    const named = chain.flatMap((n) => plainName(n) ?? []);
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
  for (const [path, list] of byFile) {
    const syms = await fileSymbols(ctx, handle, path);
    if (!syms) continue;
    const nameOf = enclosingNamer(
      toNodes(syms.raw, splitLines(syms.text), handle.provider.outlineLabel),
    );
    for (const p of list) {
      const name = nameOf(p.line);
      if (name !== undefined) out.set(placeKey(p), name);
    }
  }
  return out;
}

const holdsPos = (r: LspRange, p: LspPosition) =>
  (r.start.line < p.line || (r.start.line === p.line && r.start.character <= p.character)) &&
  (p.line < r.end.line || (p.line === r.end.line && p.character <= r.end.character));

const span = (r: LspRange) => r.end.line - r.start.line;

/**
 * The symbol at a 0-based position: the deepest symbol (any depth) whose name range holds it;
 * for a flat answer, the smallest range that holds it. A one-line symbol whose siblings have
 * the same name and kind (an overload signature, when the server lists each one) gives the
 * largest of them: the implementation, with `at` its name's position.
 */
export function symbolAt(
  raw: readonly RawSymbol[],
  pos: LspPosition,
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
  if (span(rangeOf(sym)) === 0)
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
  | { index: number; body: Body; place: Place }
  | { index?: undefined; none: "symbol" | "library" };

/**
 * The body to print among the targets: the one whose symbol has the most lines (an
 * implementation over overload signatures); ties go to the first. `place` is where that
 * symbol is: the target, or the implementation's name when an overload signature gave way to
 * it, so a header with `place` names the symbol whose lines are shown. When none has a
 * symbol, says why: every target is outside the workspace files (`library`), or the server
 * has none.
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
  let pick: { index: number; body: Body; place: Place } | undefined;
  let local = false;
  for (const [index, t] of targets.entries()) {
    if (t.external || !holds(handle, t.path)) continue;
    local = true;
    const syms = await symbolsOf(t.path);
    if (!syms) continue;
    const sym = symbolAt(syms.raw, { line: t.line - 1, character: t.column - 1 });
    if (!sym) continue;
    const startLine = sym.range.start.line + 1;
    const endLine = Math.max(startLine, sym.range.end.line + 1);
    if (pick && endLine - startLine <= pick.body.endLine - pick.body.startLine) continue;
    const lines = splitLines(syms.text);
    pick = {
      index,
      place: sym.at ? { ...t, ...nameAt(lines, sym.at, sym.name ?? "") } : t,
      body: {
        startLine,
        endLine,
        lines: lines.slice(startLine - 1, endLine),
        members: sym.members,
      },
    };
  }
  return pick ?? { none: local ? "symbol" : "library" };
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
