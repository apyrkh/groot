import type { FileGaps } from "../core/gaps";
import { gapNotes } from "../core/notes";
import { isInside, join, relative } from "../core/paths";
import { resolvePosition, splitLines } from "../core/position";
import type { ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import { mainCheckout } from "../core/worktree";
import { RequestTimeoutError } from "../lsp/client";
import { MissingFileError } from "../lsp/document-store";
import type { ServerHandle } from "../lsp/server-handle";
import type { SymbolTier } from "../providers/types";
import type { LspPosition, LspRange } from "./common";
import { displayPath, trailer } from "./format/shared";
import {
  formatWorkspaceSymbol,
  WORKSPACE_SYMBOL_MAX_LIMIT,
  type WorkspaceSymbolEntry,
  warmupNote,
} from "./format/workspace-symbol";
import { labelLine, labelLines, nameColumn, SYMBOL_KINDS } from "./outline";

/** `SymbolInformation` or `WorkspaceSymbol` (whose location may have no range). */
interface WorkspaceSymbol {
  name: string;
  kind: number;
  containerName?: string;
  location: { uri: string; range?: LspRange };
}

/** Matches looked at before the limit; the server ranks, so the tail is not worth the reads. */
const MAX_CONSIDERED = 500;

/** Closest names given for a name that no symbol has. */
const MAX_CLOSEST = 3;
/** Close words that the server is asked about: most of them are symbols. */
const MAX_CLOSE_WORDS = 8;

/** One match of the search, as data (`ToolResult.data` of `symbols`). */
export interface SymbolMatch extends WorkspaceSymbolEntry {
  /** Absolute path. */
  file: string;
  /** 0-based character where the server's range starts on `line`. */
  start?: number;
  /** Source text of the line of the name; empty when the server gave no line. */
  lineText: string;
  /** From `LanguageProvider.symbolTier`; 2 when the provider has none. */
  tier: SymbolTier;
  /** The LSP kind is a method, property, field or enum member. */
  member: boolean;
  /** Not a member, and the server gave no container. */
  topLevel: boolean;
  /** Set when the file has several declarations of the name (see `groupDeclarations`). */
  same?: SameName;
}

/** What several declarations of one name in one file are to each other. */
export interface SameName {
  /** Declarations with the same number are one symbol. */
  symbol: number;
  /** Declarations with the same number share their uses; a type and a value of one name do not. */
  half: number;
  /** 1-based place of the name. */
  line: number;
  column: number;
}

/** LSP symbol kinds of a member: Method, Property, Field, EnumMember. */
const MEMBER_KINDS = new Set([6, 7, 8, 22]);

export interface SymbolSearch {
  /** The matches to show (cut to the limit). */
  entries: SymbolMatch[];
  /** Matches before the cut. */
  total: number;
  notes: string[];
  /**
   * Data only, not shown: every considered match whose own name (without the container) is
   * exactly the query, not cut to the limit. For a front end that needs the full set of one name.
   */
  exact: SymbolMatch[];
  /** Notes for files that were not searched and may hold the name; part of `notes` too. */
  fileNotes: string[];
  /** Set when the server was still loading: elapsed ms. `exact` may then be incomplete. */
  warmingMs?: number;
  /**
   * True when `exact` may be incomplete: the server's answer was cut inside the exact matches
   * (a ranked answer lists them first, so a cut that ends on one may have dropped more), or
   * more matches came than this tool looks at, files that hold the query stayed closed in a
   * root with no project config, a per-project engine had projects the warm-up left unloaded, or the
   * server was still loading.
   */
  exactCut: boolean;
  /**
   * Matches left out as the main checkout's copy of a worktree file (see `dropMainCopies`):
   * the file inside the root, and the left-out file.
   */
  twins: { file: string; copy: string }[];
}

/**
 * In a linked git worktree, the language server can load a package twice: from the worktree,
 * and from the main checkout (module resolution walks up into it). A match in the main
 * checkout is left out when the same name is on the same line of the same file of the root:
 * one symbol seen twice, not a second symbol.
 */
async function dropMainCopies(
  ctx: ToolContext,
  found: Pick<SymbolSearch, "entries" | "exact" | "total">,
): Promise<SymbolSearch["twins"]> {
  const all = [...found.entries, ...found.exact];
  const root = await ctx.realpath(ctx.root);
  if (all.every((m) => isInside(m.file, root))) return [];
  const main = await mainCheckout(root, ctx);
  if (main === undefined) return [];
  const keys = new Set(all.map((m) => `${m.file}\0${m.line}\0${m.name}`));
  const dropped = new Set<SymbolMatch>();
  const twins = new Map<string, string>();
  for (const m of all) {
    if (isInside(m.file, root) || !isInside(m.file, main)) continue;
    const file = join(root, relative(main, m.file));
    if (!keys.has(`${file}\0${m.line}\0${m.name}`)) continue;
    dropped.add(m);
    twins.set(m.file, file);
  }
  found.total -= dropped.size;
  found.entries = found.entries.filter((m) => !dropped.has(m));
  found.exact = found.exact.filter((m) => !dropped.has(m));
  return [...twins].map(([copy, file]) => ({ file, copy }));
}

/**
 * Asks the server which declarations of one name in one file are one symbol: they share their
 * uses (overloads, merged interfaces, a getter and its setter), or they are a type and a value,
 * which have uses of their own but one definition. So has a CommonJS export of a function by its
 * name, where only the export leads to the function. When the server cannot say, each is its own.
 */
async function groupDeclarations(
  ctx: ToolContext,
  handle: ServerHandle,
  matches: readonly SymbolMatch[],
): Promise<void> {
  const groups = new Map<string, SymbolMatch[]>();
  for (const m of matches) {
    const key = `${m.file}\0${m.name}`;
    const group = groups.get(key);
    if (group) group.push(m);
    else groups.set(key, [m]);
  }
  for (const group of groups.values()) {
    const file = group[0]?.file;
    if (group.length < 2 || file === undefined) continue;
    const lent = await handle.borrow(file).catch((e: unknown) => {
      if (e instanceof MissingFileError) return undefined;
      throw e;
    });
    if (!lent) continue;
    const { doc, release } = lent;
    try {
      const lines = splitLines(doc.text);
      const uri = ctx.toFileUri(file);
      const places = group.flatMap((match) => {
        const at = namePlace(match, lines, doc.text);
        return at ? [{ match, at }] : [];
      });
      /** The places (`line:character`) that a request at a declaration answers with. */
      const answer = async (method: string, position: LspPosition) => {
        const raw = await handle
          .request<unknown>(method, { textDocument: { uri }, position }, ctx.signal)
          .catch((e: unknown) => {
            if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
            return null;
          });
        // Highlights have no URI: they are places of this file.
        const own = (Array.isArray(raw) ? raw : raw ? [raw] : []) as {
          uri?: string;
          targetUri?: string;
          range?: LspRange;
          targetSelectionRange?: LspRange;
        }[];
        return new Set(
          own
            .filter((l) => ctx.fromFileUri(l.targetUri ?? l.uri ?? uri) === file)
            .map((l) => placeOf((l.targetSelectionRange ?? l.range)?.start)),
        );
      };
      let halves = 0;
      for (const { match, at } of places) {
        if (match.same) continue;
        const uses = await answer("textDocument/documentHighlight", at);
        const half = halves++;
        const joined = places.filter((p) => !p.match.same && uses.has(placeOf(p.at)));
        for (const p of [{ match, at }, ...joined])
          p.match.same = {
            symbol: half,
            half,
            line: p.at.line + 1,
            column: p.at.character + 1,
          };
      }
      if (halves < 2) continue;
      for (const { match, at } of places) {
        // A member and its namesake are two symbols, whatever the server shows for them.
        if (!match.same || match.member) continue;
        const defs = await answer("textDocument/definition", at);
        for (const p of places) {
          const [a, b] = [match.same.symbol, p.match.same?.symbol];
          if (b === undefined || a === b || p.match.member || !defs.has(placeOf(p.at))) continue;
          for (const { match: q } of places)
            if (q.same?.symbol === a || q.same?.symbol === b) q.same.symbol = Math.min(a, b);
        }
      }
    } finally {
      await release();
    }
  }
}

const placeOf = (p: LspPosition | undefined) => (p ? `${p.line}:${p.character}` : "");

/** Where the name of a match is: on its line after the start, else near it (after a decorator). */
function namePlace(
  match: SymbolMatch,
  lines: readonly string[],
  text: string,
): LspPosition | undefined {
  if (match.line === undefined) return undefined;
  const name = match.name.slice(match.name.lastIndexOf(".") + 1);
  const character = nameColumn(lines[match.line - 1] ?? "", name, match.start ?? 0);
  if (character >= 0) return { line: match.line - 1, character };
  const found = resolvePosition(text, { line: match.line, symbol: name });
  return found.ok ? { line: found.lspLine, character: found.character } : undefined;
}

/** The workspace symbol search without the formatting: matches as data, or an error result. */
export async function searchWorkspaceSymbols(
  ctx: ToolContext,
  query: string,
  limit: number,
  group = false,
): Promise<SymbolSearch | ToolResult> {
  const spaces = await ctx.workspaces(query);
  if (spaces.length === 0)
    return { text: "no source files of a supported language in the workspace", isError: true };
  const usable = spaces.filter((s) => s.handle.caps.workspaceSymbol);
  if (usable.length === 0)
    return {
      text: "this language server has no workspace symbol support; use rg",
      isError: true,
    };

  const entries: SymbolMatch[] = [];
  const exact: SymbolMatch[] = [];
  let exactCut = false;
  /** The server of each exact match's file. */
  const servers = new Map<string, ServerHandle>();
  let total = 0;
  const notes: string[] = [];
  const fileNotes: string[] = [];
  let warmingMs: number | undefined;
  const seen = new Set<string>();
  for (const space of usable) {
    const { handle, provider } = space;
    const files: Promise<FileGaps> = ctx.fileGaps(handle, query);
    // Awaited after the request, which may fail first.
    files.catch(() => {});
    const leftOut = await ctx.leftOut(handle);
    const raw = (await handle.workspaceSymbols(query, ctx.signal)) as WorkspaceSymbol[] | null;
    // Per file: its lines, and the same lines as the label rules see them.
    const texts = new Map<string, { lines: readonly string[]; rule: readonly string[] }>();
    const all = raw ?? [];
    const lower = query.toLowerCase();
    const isExactAnyCase = (s: WorkspaceSymbol) => s.name.toLowerCase() === lower;
    const cap = handle.workspaceSymbolCap;
    if (cap !== undefined && all.length >= cap) {
      // A per-project engine joins answers that each project cut at the cap and ranked on its
      // own: an exact name anywhere may come from a project that dropped more. A single answer
      // is ranked exact names first, so only a last entry that is an exact name can mean that.
      const last = all[Math.min(all.length, MAX_CONSIDERED) - 1];
      if (
        handle.workspaceSymbolPerProject ? all.some(isExactAnyCase) : last && isExactAnyCase(last)
      )
        exactCut = true;
    }
    // Exact names past what this tool looks at are dropped.
    if (all.slice(MAX_CONSIDERED).some(isExactAnyCase)) exactCut = true;
    for (const s of all.slice(0, MAX_CONSIDERED)) {
      let path: string;
      try {
        path = ctx.fromFileUri(s.location.uri);
      } catch {
        continue; // not a file: URI
      }
      if (leftOut(path) !== undefined) continue;
      const index = s.location.range?.start.line;
      const key = `${path}:${index}:${s.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      total++;
      const isExact = s.name === query;
      if (entries.length >= limit && !isExact) continue;
      let label = SYMBOL_KINDS[s.kind] ?? "symbol";
      let lineText = "";
      if (index !== undefined) {
        let text = texts.get(path);
        if (!text) {
          const lines = splitLines((await ctx.readText(path)) ?? "");
          text = { lines, rule: labelLines(lines) };
          texts.set(path, text);
        }
        lineText = text.lines[index] ?? "";
        // The range starts at the declaration; the label window is centred on the name, as in
        // `outline` (on a long line the name can be far from the start).
        const start = s.location.range?.start.character ?? 0;
        const at = nameColumn(lineText, s.name, start);
        const custom = provider.outlineLabel?.({
          kind: s.kind,
          name: s.name,
          line: labelLine(lineText, at < 0 ? start : at),
          lines: text.rule,
          index,
          parent: undefined,
        });
        if (custom === null) {
          if (entries.length < limit) total--; // an import binding, not a declaration
          continue;
        }
        label = custom ?? label;
      }
      const tier =
        provider.symbolTier?.({
          relPath: relative(handle.root, path),
          inContainer: Boolean(s.containerName),
          lineText,
        }) ?? 2;
      const match: SymbolMatch = {
        name: s.containerName ? `${s.containerName}.${s.name}` : s.name,
        label,
        path: displayPath(ctx.base(handle.root), path),
        ...(index !== undefined
          ? { line: index + 1, start: s.location.range?.start.character ?? 0 }
          : {}),
        file: path,
        lineText,
        tier,
        member: MEMBER_KINDS.has(s.kind),
        topLevel: !MEMBER_KINDS.has(s.kind) && !s.containerName,
      };
      if (isExact) {
        exact.push(match);
        servers.set(path, handle);
      }
      if (entries.length < limit) entries.push(match);
    }
    // Files that hold the query stayed closed, so a server that sees only open files missed them.
    if (space.warm.filesLeft) exactCut = true;
    // A per-project engine searched only the projects the warm-up loaded (or the scan stopped early).
    if (space.warm.projectsCapped) exactCut = true;
    const note = warmupNote(space.warm);
    if (note) notes.push(note);
    if (space.warmingMs !== undefined) warmingMs = Math.max(warmingMs ?? 0, space.warmingMs);
    // The scan limit has its own note, and cuts the search.
    const gaps = { ...(await files), walkCapped: false, unsearched: [], lost: [] };
    fileNotes.push(...gapNotes(gaps, (p) => displayPath(ctx.base(handle.root), p)));
  }
  const found = { entries, total, exact };
  const twins = await dropMainCopies(ctx, found);
  if (group)
    for (const handle of new Set(servers.values()))
      await groupDeclarations(
        ctx,
        handle,
        found.exact.filter((m) => servers.get(m.file) === handle),
      );
  return {
    ...found,
    notes: trailer([...notes, ...fileNotes], warmingMs),
    fileNotes,
    exactCut: exactCut || warmingMs !== undefined,
    ...(warmingMs === undefined ? {} : { warmingMs }),
    twins,
  };
}

/** `ToolResult.data` of `symbols` with `closest`: for a name that no symbol has. */
export interface ClosestNames {
  closest: string[];
}

/** The words of the sources closest to `name` that the server knows as symbols. */
async function closestSymbols(
  ctx: ToolContext,
  handle: ServerHandle,
  name: string,
): Promise<string[]> {
  const out: string[] = [];
  const leftOut = await ctx.leftOut(handle);
  for (const word of (await ctx.closestWords(handle, name)).slice(0, MAX_CLOSE_WORDS)) {
    if (out.length === MAX_CLOSEST) break;
    const raw = (await handle.workspaceSymbols(word, ctx.signal)) as WorkspaceSymbol[] | null;
    const isOwn = ({ location }: WorkspaceSymbol) => {
      try {
        return leftOut(ctx.fromFileUri(location.uri)) === undefined;
      } catch {
        return false; // not a file: URI
      }
    };
    if (raw?.some((s) => s.name === word && isOwn(s))) out.push(word);
  }
  return out;
}

export const workspaceSymbolTool: ToolSpec = {
  name: "symbols",
  args: [
    { name: "query", type: "string", required: true },
    {
      name: "limit",
      flag: "limit",
      type: "integer",
      default: 20,
      min: 1,
      max: WORKSPACE_SYMBOL_MAX_LIMIT,
    },
    // Data only: `SymbolMatch.same` of the exact matches.
    { name: "group", type: "boolean", default: false },
    // Data only: `ClosestNames`, and no search of the query itself.
    { name: "closest", type: "boolean", default: false },
  ],
  async run(ctx, args) {
    const query = (args.query as string).trim();
    if (query === "") return { text: "bad query: must not be empty", isError: true };
    if (args.closest === true) {
      const names: string[] = [];
      for (const { handle } of await ctx.workspaces(query))
        if (handle.caps.workspaceSymbol) names.push(...(await closestSymbols(ctx, handle, query)));
      const data: ClosestNames = { closest: names.slice(0, MAX_CLOSEST) };
      return { text: "", data };
    }
    const found = await searchWorkspaceSymbols(
      ctx,
      query,
      args.limit as number,
      args.group === true,
    );
    if ("text" in found) return found;
    return {
      text: formatWorkspaceSymbol({ query, ...found }),
      data: found,
    };
  },
};
