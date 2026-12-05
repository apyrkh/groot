import { splitLines } from "../core/position";
import type { ToolContext, ToolSpec } from "../core/tool-core";
import {
  extraArg,
  isResult,
  type Located,
  locate,
  positionArgs,
  toLocations,
  toPlace,
} from "./common";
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
 * The declaration text between an interface's name and the `{` of its body, white space made
 * one space (`extends ButtonProps, Themed`, `<T>`): what the agent needs to know that more
 * members come from elsewhere. Brackets inside it (`Base<{ a: T }>`) are skipped. Empty when
 * there is none, or when the name or the body is not found within the member line limit.
 */
function declarationHead(lines: readonly string[], node: OutlineNode): string {
  const first = lines[node.line - 1] ?? "";
  const at = first.search(new RegExp(`(?<![\\w$])${node.name.replace(/[$]/g, "\\$")}(?![\\w$])`));
  if (at < 0) return "";
  let text = first.slice(at + node.name.length);
  for (let i = node.line; i < node.line + MEMBER_MAX_LINES - 1 && i < lines.length; i++)
    text += `\n${lines[i]}`;
  let depth = 0;
  for (let c = 0; c < text.length; c++) {
    const ch = text[c] as string;
    if (ch === "{" && depth === 0) return text.slice(0, c).replace(/\s+/g, " ").trim();
    if ("{(<[".includes(ch)) depth++;
    else if ("})]".includes(ch) || (ch === ">" && text[c - 1] !== "=")) depth--;
  }
  return "";
}

/**
 * The members of the interface that is the type of the hovered name: the type definition must
 * be one place, and the outline symbol there an interface with members or a head. Undefined otherwise, and when a
 * request fails or times out (the hover stays as it is); a cancel throws.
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
    if (!node) return undefined;
    const head = declarationHead(lines, node);
    if (node.children.length === 0 && head === "") return undefined;
    return {
      name: node.name,
      ...(head ? { head } : {}),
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
    if (ctx.signal.aborted) throw e;
    return undefined;
  }
}

export const hoverTool: ToolSpec = {
  name: "lsp_hover",
  args: [...positionArgs, extraArg],
  async run(ctx, args) {
    const found = await locate(ctx, args, args.extra === true ? "hover" : undefined);
    if (isResult(found)) return found;
    // Asked in parallel with the language server; nothing when no extra server was started.
    const extra = found.server.askExtra(found.params);
    const raw = await found.server.handle.request<HoverResult | null>(
      "textDocument/hover",
      found.params,
      ctx.signal,
    );
    const text = hoverText(raw);
    // Only after a real hover: an empty one says so and nothing more.
    const members = text.trim() === "" ? undefined : await interfaceMembers(ctx, found);
    const extras = await extra;
    return {
      text: formatHover({
        symbol: found.symbol,
        at: found.at,
        text,
        server: found.server.provider.label.toLowerCase(),
        others: extras.answers.map((a) => ({
          server: a.server,
          text: hoverText(a.result as HoverResult | null),
        })),
        ...(members ? { members } : {}),
        notes: trailer([...found.notes, ...extras.notes], found.server.warmingMs, ctx.oneShot),
      }),
    };
  },
};
