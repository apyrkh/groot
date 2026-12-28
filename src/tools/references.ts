import type { ArgSpec } from "../core/args";
import { unreadNote } from "../core/mentions";
import { gapNotes } from "../core/notes";
import type { ToolSpec } from "../core/tool-core";
import { isResult, locate, placeKey, positionArgs, sendEdited, staleFiles } from "./common";
import { enclosingNames } from "./enclosing";
import { formatReferences, type RefItem } from "./format/references";
import { displayPath, lineAt } from "./format/shared";
import { searchReferences, twinArg, twinPosition } from "./ref-search";
import { testReferences } from "./test-references";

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
  // Only the uses in tests, each under its test.
  { name: "tests", type: "boolean", default: false },
];

export const referencesTool: ToolSpec = {
  name: "refs",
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

    const limit = args.limit as number;
    const offset = args.offset as number;
    const base = ctx.base(handle.root);
    const notes = [
      ...found.notes,
      ...(search.unread ? [unreadNote(search.unread, (p) => displayPath(base, p))] : []),
      ...gapNotes(search.gaps, (p) => displayPath(base, p)),
    ];
    const texts = new Map<string, string>();
    // The uses in tests are picked from all places, by the text of their files.
    const looked = () => (args.tests === true ? places : places.slice(offset, offset + limit));
    const read = async () => {
      for (const r of looked())
        if (!texts.has(r.path)) texts.set(r.path, (await ctx.readText(r.path)) ?? "");
    };
    await read();
    // Files edited on disk meanwhile: send them, then ask again.
    const stale = await staleFiles(ctx, found.server, looked(), texts);
    if (stale.length > 0) {
      await sendEdited(ctx, found, stale);
      places = (await search.ask()).places;
      texts.clear();
      await read();
    }
    if (args.tests === true)
      return {
        text: await testReferences(ctx, found, { places, texts }, { limit, offset }, notes),
      };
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
        root: base,
        symbol: found.symbol,
        at: found.at,
        refs,
        limit,
        offset,
        snippets,
        snippetsHint: auto && !snippets,
        notes,
      }),
    };
  },
};
