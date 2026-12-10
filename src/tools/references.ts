import type { ArgSpec } from "../core/args";
import { unreadNote } from "../core/mentions";
import { unsearchedNotes } from "../core/notes";
import type { ToolSpec } from "../core/tool-core";
import { isResult, locate, type Place, positionArgs, staleFiles } from "./common";
import { enclosingNames } from "./enclosing";
import { formatReferences, type RefItem } from "./format/references";
import { displayPath, lineAt, trailer } from "./format/shared";
import { placeKey, searchReferences, twinArg, twinPosition } from "./ref-search";

export const DEFAULT_LIMIT = 100;
/** Auto snippets: on when the total reference count is at most this. */
export const AUTO_SNIPPETS_MAX = 10;

const referenceArgs: readonly ArgSpec[] = [
  {
    name: "limit",
    flag: "limit",
    type: "integer",
    min: 1,
    max: 200,
    default: DEFAULT_LIMIT,
  },
  {
    name: "offset",
    flag: "offset",
    type: "integer",
    min: 0,
    default: 0,
  },
  {
    name: "includeDeclaration",
    type: "boolean",
    default: false,
  },
  {
    name: "snippets",
    type: "boolean",
  },
];

export const referencesTool: ToolSpec = {
  name: "lsp_references",
  args: [...positionArgs, ...referenceArgs, twinArg],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    const search = await searchReferences(ctx, found, {
      withDeclaration: args.includeDeclaration === true,
      twin: await twinPosition(ctx, found, args),
    });
    let places = search.places;
    const warmingMs = search.warmingMs;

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
      places = (await search.ask()).places;
      texts.clear();
      await read(places.slice(offset, offset + limit));
    }
    const auto = args.snippets === undefined;
    const snippets = auto ? places.length <= AUTO_SNIPPETS_MAX : args.snippets === true;
    const refs: RefItem[] = places;
    const page = refs.slice(offset, offset + limit);
    // Names for the shown page only; a failed symbols request leaves a file's names out.
    const names = await enclosingNames(ctx, handle, places.slice(offset, offset + limit), texts);
    for (const r of page) {
      const name = names.get(placeKey(r));
      if (name !== undefined) r.name = name;
      if (snippets) r.lineText = lineAt(texts.get(r.path) ?? "", r.line - 1);
    }
    return {
      text: formatReferences({
        root: ctx.base(handle.root),
        symbol: found.symbol,
        at: found.at,
        refs,
        limit,
        offset,
        snippets,
        snippetsHint: auto && !snippets,
        notes: trailer(
          [
            ...found.notes,
            ...unsearchedNotes(
              search.unsearched.map((f) => ({
                ...f,
                path: displayPath(ctx.base(handle.root), f.path),
              })),
              search.tooMany,
              ctx.oneShot,
            ),
            ...(search.unread ? [unreadNote(search.unread)] : []),
          ],
          warmingMs,
          ctx.oneShot,
        ),
      }),
    };
  },
};
