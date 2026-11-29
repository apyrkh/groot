import type { ArgSpec } from "../core/args";
import type { ToolSpec } from "../core/tool-core";
import {
  isResult,
  type LspLocation,
  type LspLocationLink,
  locate,
  type Place,
  positionArgs,
  staleFiles,
  toLocations,
  toPlace,
} from "./common";
import { formatReferences, type RefItem } from "./format/references";
import { lineAt, trailer } from "./format/shared";

export const DEFAULT_LIMIT = 30;
/** Auto snippets: on when the total reference count is at most this. */
export const AUTO_SNIPPETS_MAX = 10;
const MAX_STABLE_TRIES = 3;

const referenceArgs: readonly ArgSpec[] = [
  {
    name: "limit",
    type: "integer",
    min: 1,
    max: 200,
    default: DEFAULT_LIMIT,
    description: "Max refs per page",
  },
  {
    name: "offset",
    type: "integer",
    min: 0,
    default: 0,
    description: "Refs to skip (paging)",
  },
  {
    name: "includeDeclaration",
    type: "boolean",
    default: false,
    description: "Also list the declaration",
  },
  {
    name: "snippets",
    type: "boolean",
    description: `Source line per ref. Omit for auto: on for ${AUTO_SNIPPETS_MAX} refs or fewer in total`,
  },
];

const placeKey = (p: Place) => `${p.path}:${p.line}:${p.column}`;

function sortPlaces(places: Place[]): Place[] {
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

export const referencesTool: ToolSpec = {
  name: "lsp_references",
  description: "All uses of a symbol, grouped by file, paged.",
  args: [...positionArgs, ...referenceArgs],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    // The server's own includeDeclaration=false depends on where it is asked: from a use
    // site or an import it keeps the declaration and may drop other lines. So always ask
    // for everything, and drop the declaration (the definition targets) here.
    const withDecl = args.includeDeclaration === true;
    const params = { ...found.params, context: { includeDeclaration: true } };
    const ask = async () => {
      const [raw, defs] = await Promise.all([
        handle.request<LspLocation[] | null>("textDocument/references", params, ctx.signal),
        withDecl
          ? undefined
          : handle
              .request<unknown>("textDocument/definition", found.params, ctx.signal)
              // A failed definition must not fail references: keep the unfiltered list.
              // A cancel still stops the tool.
              .catch((e: unknown) => {
                if (ctx.signal?.aborted) throw e;
                return undefined;
              }),
      ]);
      const decl = new Set(
        toLocations(defs as LspLocation | LspLocationLink | null)
          .map((l) => toPlace(ctx, l))
          .map(placeKey),
      );
      return sortPlaces(
        toLocations(raw)
          .map((l) => toPlace(ctx, l))
          .filter((p) => !decl.has(placeKey(p))),
      );
    };

    // Cross-project results need every dependent project loaded first (A5 step 3).
    // Skipped when the server already hit its readiness cap (the answer says "retry"; a
    // second and third wait would only multiply the cap) or when there is no identifier.
    let warmingMs = found.server.warmingMs;
    let opened = 0;
    if (warmingMs === undefined && found.symbol !== "") {
      const deps = await ctx.openDependents(handle, found.symbol);
      opened = deps.opened;
      if (!deps.ready) warmingMs = deps.ms;
    }
    let places = await ask();
    if (opened > 0 || places.length === 0) {
      for (let i = 0; i < MAX_STABLE_TRIES; i++) {
        const again = await ask();
        const same = again.length === places.length;
        places = again;
        if (same) break;
      }
    }

    const limit = args.limit as number;
    const offset = args.offset as number;
    const texts = new Map<string, string>();
    const read = async (page: readonly Place[]) => {
      for (const r of page)
        if (!texts.has(r.path)) texts.set(r.path, (await ctx.readText(r.path)) ?? "");
    };
    await read(places.slice(offset, offset + limit));
    // Files edited on disk and not open yet: send them, then ask again.
    const stale = staleFiles(found.server, places.slice(offset, offset + limit), texts);
    if (stale.length > 0) {
      for (const path of stale) await handle.sync(path);
      places = await ask();
      texts.clear();
      await read(places.slice(offset, offset + limit));
    }
    const auto = args.snippets === undefined;
    const snippets = auto ? places.length <= AUTO_SNIPPETS_MAX : args.snippets === true;
    const refs: RefItem[] = places;
    if (snippets) {
      for (const r of refs.slice(offset, offset + limit))
        r.lineText = lineAt(texts.get(r.path) ?? "", r.line - 1);
    }
    return {
      text: formatReferences({
        root: handle.root,
        symbol: found.symbol,
        at: found.at,
        refs,
        limit,
        offset,
        snippets,
        snippetsHint: auto && !snippets,
        notes: trailer(found.notes, warmingMs),
      }),
    };
  },
};
