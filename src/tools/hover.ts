import type { ToolSpec } from "../core/tool-core";
import { isResult, locate, positionArgs } from "./common";
import { formatHover } from "./format/hover";
import { trailer } from "./format/shared";

type MarkedString = string | { language?: string; value: string };
interface HoverResult {
  contents?: MarkedString | MarkedString[] | { kind?: string; value: string } | null;
}

/** Flattens the three LSP hover content shapes into one markdown string. */
export function hoverText(result: HoverResult | null): string {
  const c = result?.contents;
  if (c === undefined || c === null) return "";
  const one = (m: MarkedString | null | undefined) =>
    typeof m === "string" ? m : typeof m?.value === "string" ? m.value : "";
  if (Array.isArray(c)) return c.map(one).join("\n\n");
  return one(c as MarkedString);
}

export const hoverTool: ToolSpec = {
  name: "lsp_hover",
  description: "Type signature and short docs of a symbol. Give file, line and the symbol text.",
  args: [...positionArgs],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const raw = await found.server.handle.request<HoverResult | null>(
      "textDocument/hover",
      found.params,
      ctx.signal,
    );
    return {
      text: formatHover({
        symbol: found.symbol,
        at: found.at,
        text: hoverText(raw),
        notes: trailer(found.notes, found.server.warmingMs),
      }),
    };
  },
};
