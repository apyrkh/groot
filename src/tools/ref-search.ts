import type { UnsearchedFile } from "../core/dependents";
import type { UnreadMentions } from "../core/mentions";
import type { ToolContext } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import {
  type Located,
  type LspLocation,
  type LspLocationLink,
  type Place,
  toLocations,
  toPlace,
} from "./common";
import { fileLocal } from "./enclosing";

const MAX_STABLE_TRIES = 3;

export const placeKey = (p: Place) => `${p.path}:${p.line}:${p.column}`;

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
  /** Definition targets (empty when `withDeclaration` skipped the request, or it failed). */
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
 * first (A5 step 3), then asked until the count is stable.
 *
 * The server's own includeDeclaration=false depends on where it is asked: from a use site or
 * an import it keeps the declaration and may drop other lines. So always ask for everything and
 * drop the declaration (the definition targets) here.
 */
export async function searchReferences(
  ctx: ToolContext,
  found: Located,
  opts: { withDeclaration: boolean },
): Promise<RefSearch> {
  const { handle } = found.server;
  const params = { ...found.params, context: { includeDeclaration: true } };
  const ask = async () => {
    const [raw, rawDefs] = await Promise.all([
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
    ]);
    const defs = toLocations(rawDefs as LspLocation | LspLocationLink | null).map((l) =>
      toPlace(ctx, l),
    );
    const decl = new Set(defs.map(placeKey));
    const places = sortPlaces(
      toLocations(raw)
        .map((l) => toPlace(ctx, l))
        .filter((p) => !decl.has(placeKey(p))),
    );
    return { places, defs };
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
