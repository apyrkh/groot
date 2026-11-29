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
import { type DefinitionTarget, formatDefinition, MAX_DEFINITIONS } from "./format/definition";
import { lineAt, trailer } from "./format/shared";

export const definitionTool: ToolSpec = {
  name: "lsp_definition",
  description:
    "Where a symbol is defined: path:line:col plus the signature line. Give file, line and the symbol text.",
  args: [...positionArgs],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const ask = async () => {
      const raw = await found.server.handle.request<unknown>(
        "textDocument/definition",
        found.params,
        ctx.signal,
      );
      const seen = new Set<string>();
      return toLocations(raw as LspLocation | LspLocationLink | null)
        .map((l) => toPlace(ctx, l))
        .filter((p) => {
          const k = `${p.path}:${p.line}:${p.column}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
    };
    const texts = new Map<string, string>();
    const read = async (shown: readonly Place[]) => {
      for (const p of shown)
        if (!texts.has(p.path)) texts.set(p.path, (await ctx.readText(p.path)) ?? "");
    };
    let places = await ask();
    await read(places.slice(0, MAX_DEFINITIONS));
    // A target file edited on disk and not open yet: send it, then ask again.
    const stale = staleFiles(found.server, places.slice(0, MAX_DEFINITIONS), texts);
    if (stale.length > 0) {
      for (const path of stale) await found.server.handle.sync(path);
      places = await ask();
      texts.clear();
      await read(places.slice(0, MAX_DEFINITIONS));
    }
    const targets: DefinitionTarget[] = places
      .slice(0, MAX_DEFINITIONS)
      .map((p) => ({ ...p, lineText: lineAt(texts.get(p.path) ?? "", p.line - 1) }));
    return {
      text: formatDefinition({
        root: found.server.handle.root,
        symbol: found.symbol,
        at: found.at,
        targets: [
          ...targets,
          ...places.slice(MAX_DEFINITIONS).map((p) => ({ ...p, lineText: "" })),
        ],
        notes: trailer(found.notes, found.server.warmingMs),
      }),
    };
  },
};
