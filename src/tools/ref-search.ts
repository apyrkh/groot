import type { ArgSpec } from "../core/args";
import { type DependentsResult, escapeRegExp, type Uses } from "../core/dependents";
import { type FileGaps, type Gaps, type LostRequest, partlyLeft } from "../core/gaps";
import type { UnreadMentions } from "../core/mentions";
import { isInside, relative } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import type { ModuleUses } from "../providers/types";
import {
  type Located,
  type LspLocation,
  type LspLocationLink,
  type Place,
  placeKey,
  toLocations,
  toPlace,
} from "./common";
import { fileLocal } from "./enclosing";

const MAX_STABLE_TRIES = 3;

/** The main checkout's copy of the declaration's file (see `SymbolSearch.twins`). */
export const twinArg: ArgSpec = { name: "twin", type: "string" };

/**
 * The declaration's position in the twin file, asked in the same server (it loaded both
 * copies). Undefined when there is no twin, or the twin's line does not hold the name: then
 * only the worktree's own answer is given.
 */
export async function twinPosition(
  ctx: ToolContext,
  found: Located,
  args: Record<string, unknown>,
): Promise<Located["params"] | undefined> {
  if (typeof args.twin !== "string" || found.symbol === "") return undefined;
  const doc = await found.server.handle.sync(args.twin).catch(() => undefined);
  const line = splitLines(doc?.text ?? "")[found.pos.lspLine];
  if (line === undefined) return undefined;
  // The name as a whole word: `homeTitle` must not land in `homeTitleSize` on an edited line.
  const chars = found.server.handle.provider.identifierChars ?? "\\w";
  const word = new RegExp(`(?<![${chars}])${escapeRegExp(found.symbol)}(?![${chars}])`);
  const character =
    line === found.pos.lineText ? found.pos.character : (word.exec(line)?.index ?? -1);
  if (character < 0) return undefined;
  return {
    textDocument: { uri: ctx.toFileUri(args.twin) },
    position: { line: found.pos.lspLine, character },
  };
}

/** De-duplicated, sorted by path then position. */
export function sortPlaces(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places
    .filter((p) => {
      const k = placeKey(p);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) =>
      a.path === b.path ? a.line - b.line || a.column - b.column : a.path < b.path ? -1 : 1,
    );
}

export interface RefSearch {
  /** All references, sorted; without the declaration unless `withDeclaration`. */
  places: Place[];
  /**
   * Definition targets that the references cover, else all of them (empty when
   * `withDeclaration` skipped the request, or it failed).
   */
  defs: Place[];
  /** Asks again (for a retry after a file was synced). */
  ask(): Promise<{ places: Place[]; defs: Place[] }>;
  /** What the answer may miss. */
  gaps: Gaps;
  /** Text mentions of the name in files that no server reads. */
  unread: UnreadMentions | undefined;
}

/** The error of a request that costs only a part of the answer; a cancel or a timeout throws again. */
export function softError(ctx: ToolContext, e: unknown): undefined {
  if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
  return undefined;
}

/** Asks until the size of the answer is stable: the server may still be busy with what was opened. */
export async function askStable<T>(
  ask: () => Promise<T>,
  sizeOf: (answer: T) => number,
  first?: T,
): Promise<T> {
  let cur = first ?? (await ask());
  for (let i = 0; i < MAX_STABLE_TRIES; i++) {
    const again = await ask();
    const same = sizeOf(again) === sizeOf(cur);
    cur = again;
    if (same) break;
  }
  return cur;
}

/** Files read at once for the exports in them. */
const READ_BATCH = 64;

/**
 * Finds the projects that use a symbol, also under another name: the places of an answer may
 * export it as something else, and projects that use only that are loaded in the next step.
 */
export class UsingProjects {
  private readonly names: string[];
  private readonly modules = new Map<string, ModuleUses>();
  private readonly seen = new Set<string>();
  private opened = 0;
  /** Started first: it runs next to the requests. */
  private readonly files: Promise<FileGaps>;
  /** The last step; undefined before the first. */
  last: DependentsResult | undefined;
  warmingMs: number | undefined;

  constructor(
    private readonly ctx: ToolContext,
    private readonly handle: ServerHandle,
    symbol: string,
  ) {
    this.names = [symbol];
    this.files =
      symbol === ""
        ? Promise.resolve({ walkCapped: false, unread: [] })
        : ctx.fileGaps(handle, symbol);
    // Awaited at the end, by `gaps`: a call that fails before that must not leave it unhandled.
    this.files.catch(() => {});
  }

  /** Loads projects for the names known now; true when it loaded any. */
  async load(): Promise<boolean> {
    const uses: Uses = { names: this.names, modules: [...this.modules.values()] };
    const step = await this.ctx.openDependents(this.handle, uses, this.opened);
    this.last = step;
    this.opened += step.opened;
    if (!step.ready) this.warmingMs = step.ms;
    return step.opened > 0;
  }

  /** True when projects are left that a further name could load. */
  get more(): boolean {
    return this.warmingMs === undefined && this.last?.allLoaded === false;
  }

  /** Adds a name; true when it is new. */
  add(name: string): boolean {
    if (this.names.includes(name)) return false;
    this.names.push(name);
    return true;
  }

  /** Adds what the places export the symbol as; true when something is new. */
  async follow(places: readonly Place[]): Promise<boolean> {
    const { ctx, handle } = this;
    const { exportedAs } = handle.provider;
    if (!exportedAs) return false;
    const byFile = new Map<string, Place[]>();
    for (const p of places) {
      if (p.external || !isInside(p.path, handle.root) || this.seen.has(placeKey(p))) continue;
      this.seen.add(placeKey(p));
      byFile.set(p.path, [...(byFile.get(p.path) ?? []), p]);
    }
    let found = false;
    const files = [...byFile];
    for (let i = 0; i < files.length; i += READ_BATCH) {
      const batch = files.slice(i, i + READ_BATCH);
      const texts = await Promise.all(batch.map(([path]) => ctx.readText(path)));
      for (const [k, [path, own]] of batch.entries()) {
        // Server positions do not count a byte order mark.
        const exported = exportedAs(texts[k]?.replace(/^\uFEFF/, "") ?? "");
        if (!exported) continue;
        for (const p of own) {
          for (const as of exported(p.line - 1, p.column - 1)) {
            if (as !== "module") found = this.add(as.name) || found;
            else if (!this.modules.has(path)) {
              const uses = await ctx.moduleUses(handle, path, true);
              if (uses) this.modules.set(path, uses);
              found = uses !== undefined || found;
            }
          }
        }
      }
    }
    return found;
  }

  /** The record of what an answer with these places may miss. */
  async gaps(lost: Iterable<LostRequest>, places: readonly Place[]): Promise<Gaps> {
    return {
      ...(await this.files),
      unsearched: this.last?.unsearched ?? [],
      partly: partlyLeft(
        this.last?.partly,
        places.map((p) => relative(this.handle.root, p.path)),
      ),
      lost: [...lost],
      warmingMs: this.warmingMs,
    };
  }
}

/**
 * The reference search shared by `refs` and `brief`: dependent projects open
 * first, then asked until the count is stable.
 *
 * The server's own includeDeclaration=false depends on where it is asked: from a use site or
 * an import it keeps the declaration and may drop other lines. So always ask for everything and
 * drop the declaration (the definition targets) here.
 */
export async function searchReferences(
  ctx: ToolContext,
  found: Located,
  opts: {
    withDeclaration: boolean;
    /**
     * The main checkout's copy of the declaration, in a worktree whose imports resolve to it:
     * its references inside the root are uses of this symbol too.
     */
    twin?: Located["params"] | undefined;
  },
): Promise<RefSearch> {
  const { handle } = found.server;
  const params = { ...found.params, context: { includeDeclaration: true } };
  const { twin } = opts;
  const root = twin ? await ctx.realpath(ctx.root) : "";
  /** Requests of the last `ask` that failed. */
  const lost = new Set<LostRequest>();
  const definition = () =>
    handle
      .request<unknown>("textDocument/definition", found.params, ctx.signal)
      // A failed definition must not fail references: keep the unfiltered list.
      .catch((e: unknown) => {
        softError(ctx, e);
        lost.add("the definition");
        return undefined;
      });
  const twinRefs = async () => {
    if (!twin) return [];
    // A failure here costs only the uses bound to the twin, not the whole answer.
    const raw = await handle
      .request<LspLocation[] | null>(
        "textDocument/references",
        { ...twin, context: { includeDeclaration: true } },
        ctx.signal,
      )
      .catch((e: unknown) => {
        if (ctx.signal.aborted) throw e;
        lost.add("the main checkout");
        return null;
      });
    return toLocations(raw)
      .map((l) => toPlace(ctx, l))
      .filter((p) => isInside(p.path, root));
  };
  const ask = async () => {
    lost.clear();
    const [raw, rawDefs, viaTwin] = await Promise.all([
      handle.request<LspLocation[] | null>("textDocument/references", params, ctx.signal),
      opts.withDeclaration ? undefined : definition(),
      twinRefs(),
    ]);
    const defs = toLocations(rawDefs as LspLocation | LspLocationLink | null).map((l) =>
      toPlace(ctx, l),
    );
    const decl = new Set(defs.map(placeKey));
    const places = sortPlaces(
      [...toLocations(raw).map((l) => toPlace(ctx, l)), ...viaTwin].filter(
        (p) => !decl.has(placeKey(p)),
      ),
    );
    // A type and a value of one name share a definition, but not their references: only the
    // half that was asked about is what the places belong to.
    const covered = new Set(toLocations(raw).map((l) => placeKey(toPlace(ctx, l))));
    const own = defs.filter((d) => covered.has(placeKey(d)));
    return { places, defs: own.length > 0 ? own : defs };
  };

  const { symbol } = found;
  const projects = new UsingProjects(ctx, handle, symbol);
  projects.warmingMs = found.server.warmingMs;
  // Skipped when the server already hit its readiness cap (a second and third wait would only
  // multiply the cap) or when there is no identifier.
  const search = projects.warmingMs === undefined && symbol !== "";
  const opened = search && (await projects.load());
  let cur = await ask();
  if (opened || cur.places.length === 0) cur = await askStable(ask, (a) => a.places.length, cur);
  while (search && projects.more && (await projects.follow([...cur.places, ...cur.defs]))) {
    if (!(await projects.load())) break;
    cur = await askStable(ask, (a) => a.places.length);
  }
  const gaps = await projects.gaps(lost, [...cur.places, ...cur.defs]);

  let unread = symbol === "" ? undefined : await ctx.unreadMentions(handle, symbol);
  // A local cannot be used by a file no server reads: no note for it. Checked only when there
  // is a note, so a call without one asks nothing more.
  if (unread) {
    const defs = opts.withDeclaration
      ? toLocations((await definition()) as LspLocation | null).map((l) => toPlace(ctx, l))
      : cur.defs;
    if (defs.length === 1 && (await fileLocal(ctx, handle, symbol, defs[0]))) unread = undefined;
  }
  return { ...cur, ask, gaps, unread };
}
