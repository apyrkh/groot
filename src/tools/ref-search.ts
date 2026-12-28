import type { ArgSpec } from "../core/args";
import { escapeRegExp, type UnsearchedFile } from "../core/dependents";
import type { UnreadMentions } from "../core/mentions";
import { isInside } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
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
  warmingMs: number | undefined;
  /** Files that use the name in projects that were not loaded (relative paths). */
  unsearched: readonly UnsearchedFile[];
  /** True when those projects cannot all stay loaded at once. */
  tooMany: boolean;
  /** Text mentions of the name in files that no server reads. */
  unread: UnreadMentions | undefined;
}

/** Definition targets of the name; none when the request fails (a cancel or timeout throws). */
async function definitions(ctx: ToolContext, found: Located): Promise<Place[]> {
  const raw = await found.server.handle
    .request<unknown>("textDocument/definition", found.params, ctx.signal)
    .catch((e: unknown) => {
      if (ctx.signal?.aborted || e instanceof RequestTimeoutError) throw e;
      return null;
    });
  return toLocations(raw as LspLocation | LspLocationLink | null).map((l) => toPlace(ctx, l));
}

/**
 * The reference search shared by `lsp_references` and `symbol_brief`: dependent projects open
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
  const twinRefs = async () => {
    if (!twin) return [];
    // A failure here costs only the uses bound to the twin, not the whole answer.
    const raw = await handle
      .request<LspLocation[] | null>(
        "textDocument/references",
        { ...twin, context: { includeDeclaration: true } },
        ctx.signal,
      )
      .catch((e) => {
        if (ctx.signal?.aborted) throw e;
        return null;
      });
    return toLocations(raw)
      .map((l) => toPlace(ctx, l))
      .filter((p) => isInside(p.path, root));
  };
  const ask = async () => {
    const [raw, rawDefs, viaTwin] = await Promise.all([
      handle.request<LspLocation[] | null>("textDocument/references", params, ctx.signal),
      opts.withDeclaration
        ? undefined
        : handle
            .request<unknown>("textDocument/definition", found.params, ctx.signal)
            // A failed definition must not fail references: keep the unfiltered list.
            // A cancel or a timeout still stops the tool.
            .catch((e: unknown) => {
              if (ctx.signal?.aborted || e instanceof RequestTimeoutError) throw e;
              return undefined;
            }),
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

  // Skipped when the server already hit its readiness cap (the answer says "retry"; a
  // second and third wait would only multiply the cap) or when there is no identifier.
  let warmingMs = found.server.warmingMs;
  let opened = 0;
  let unsearched: readonly UnsearchedFile[] = [];
  let tooMany = false;
  if (warmingMs === undefined && found.symbol !== "") {
    const deps = await ctx.openDependents(handle, found.symbol);
    opened = deps.opened;
    unsearched = deps.unsearched;
    tooMany = deps.tooMany;
    if (!deps.ready) warmingMs = deps.ms;
  }
  let cur = await ask();
  if (opened > 0 || cur.places.length === 0) {
    for (let i = 0; i < MAX_STABLE_TRIES; i++) {
      const again = await ask();
      const same = again.places.length === cur.places.length;
      cur = again;
      if (same) break;
    }
  }
  let unread = found.symbol === "" ? undefined : await ctx.unreadMentions(handle, found.symbol);
  // A local cannot be used by a file no server reads: no note for it. Checked only when there
  // is a note, so a call without one asks nothing more.
  if (unread) {
    const defs = opts.withDeclaration ? await definitions(ctx, found) : cur.defs;
    if (defs.length === 1 && (await fileLocal(ctx, handle, found.symbol, defs[0])))
      unread = undefined;
  }
  return { ...cur, ask, warmingMs, unsearched, tooMany, unread };
}
