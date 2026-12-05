import { splitLines } from "../core/position";
import type { ToolContext, ToolSpec } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import { isResult, type Located, locate, positionArgs, toLocations, toPlace } from "./common";
import { fileSymbols } from "./enclosing";
import { formatHover, type HoverMembers } from "./format/hover";
import type { OutlineNode } from "./format/outline";
import { displayPath, trailer } from "./format/shared";
import { toNodes } from "./outline";

/** Lines of one member joined for its line on a hover; a longer member ends with ` …`. */
const MEMBER_MAX_LINES = 10;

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

/**
 * The members of the interface that is the type of the hovered name: the type definition must
 * be one place, and the outline symbol there an interface. Undefined otherwise, and when a
 * request fails (the hover stays as it is); a cancel and a timeout throw.
 */
async function interfaceMembers(
  ctx: ToolContext,
  found: Located,
): Promise<HoverMembers | undefined> {
  const { handle } = found.server;
  if (!handle.caps.typeDefinition || !handle.caps.documentSymbol) return undefined;
  try {
    const raw = await handle.request<unknown>(
      "textDocument/typeDefinition",
      found.params,
      ctx.signal,
    );
    const locs = toLocations(raw);
    const loc = locs[0];
    if (locs.length !== 1 || !loc) return undefined;
    const place = toPlace(ctx, loc);
    if (place.external) return undefined;
    const syms = await fileSymbols(ctx, handle, place.path);
    if (!syms) return undefined;
    const lines = splitLines(syms.text);
    const find = (ns: readonly OutlineNode[]): OutlineNode | undefined => {
      for (const n of ns) {
        if (n.line === place.line && n.label === "interface") return n;
        const inner = find(n.children);
        if (inner) return inner;
      }
      return undefined;
    };
    const node = find(toNodes(syms.raw, lines, handle.provider));
    if (!node || node.children.length === 0) return undefined;
    return {
      file: displayPath(ctx.base(handle.root), place.path),
      line: node.line,
      // A member split over lines is joined; the formatter cuts a long one.
      members: node.children.map((m) => ({
        line: m.line,
        text: lines.slice(m.line - 1, Math.min(m.endLine, m.line + MEMBER_MAX_LINES - 1)).join(" "),
        multiline: m.endLine >= m.line + MEMBER_MAX_LINES,
      })),
    };
  } catch (e) {
    if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
    return undefined;
  }
}

export const hoverTool: ToolSpec = {
  name: "lsp_hover",
  args: [...positionArgs],
  async run(ctx, args) {
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const raw = await found.server.handle.request<HoverResult | null>(
      "textDocument/hover",
      found.params,
      ctx.signal,
    );
    const text = found.server.handle.cleanHover(hoverText(raw));
    // Only after a real hover: an empty one says so and nothing more.
    const members = text.trim() === "" ? undefined : await interfaceMembers(ctx, found);
    return {
      text: formatHover({
        symbol: found.symbol,
        at: found.at,
        text,
        ...(members ? { members } : {}),
        notes: trailer(found.notes, found.server.warmingMs, ctx.oneShot),
      }),
    };
  },
};
