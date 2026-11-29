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
import {
  type DefinitionKind,
  type DefinitionTarget,
  formatDefinition,
  pageSize,
} from "./format/definition";
import { lineAt, trailer } from "./format/shared";

const MAX_STABLE_TRIES = 3;
const MAX_USE_SITES = 8;

const KINDS = ["definition", "type", "implementation"] as const;

const definitionArgs: readonly ArgSpec[] = [
  {
    name: "kind",
    type: "string",
    enum: KINDS,
    default: "definition",
    description: "definition, type (of the value) or implementation (of an interface or method)",
  },
  {
    name: "offset",
    type: "integer",
    min: 0,
    default: 0,
    description: "Targets to skip (paging)",
  },
];

const METHODS: Record<DefinitionKind, string> = {
  definition: "textDocument/definition",
  type: "textDocument/typeDefinition",
  implementation: "textDocument/implementation",
};

const NO_SUPPORT: Record<DefinitionKind, string | undefined> = {
  definition: undefined,
  type: "this language server has no type definition support; use lsp_hover",
  implementation: "this language server has no implementation support; use lsp_references",
};

const placeKey = (p: Place) => `${p.path}:${p.line}:${p.column}`;

export const definitionTool: ToolSpec = {
  name: "lsp_definition",
  description:
    "Where a symbol is defined, with its signature line. kind: its type or implementations.",
  args: [...positionArgs, ...definitionArgs],
  async run(ctx, args) {
    const kind = args.kind as DefinitionKind;
    const offset = args.offset as number;
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    if (kind === "type" && !handle.caps.typeDefinition)
      return { text: NO_SUPPORT.type as string, isError: true };
    if (kind === "implementation" && !handle.caps.implementation)
      return { text: NO_SUPPORT.implementation as string, isError: true };
    const askAt = async (params: typeof found.params) => {
      const raw = await handle.request<unknown>(METHODS[kind], params, ctx.signal);
      return toLocations(raw as LspLocation | LspLocationLink | null).map((l) => toPlace(ctx, l));
    };
    const ask = async () => {
      const all = await askAt(found.params);
      if (kind === "implementation") all.push(...(await fromUseSites()));
      const seen = new Set<string>();
      const places = all.filter((p) => {
        const k = placeKey(p);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      // Servers answer implementations in no stable order.
      return kind === "implementation"
        ? places.sort((a, b) =>
            a.path === b.path ? a.line - b.line || a.column - b.column : a.path < b.path ? -1 : 1,
          )
        : places;
    };
    // Some servers find implementations in other projects only when asked from a project that
    // uses the symbol. So also ask from the first use in each other file (bounded).
    const fromUseSites = async (): Promise<Place[]> => {
      if (!handle.caps.references) return [];
      const refs = await handle
        .request<LspLocation[] | null>(
          "textDocument/references",
          { ...found.params, context: { includeDeclaration: false } },
          ctx.signal,
        )
        .catch((e: unknown) => {
          if (ctx.signal?.aborted) throw e;
          return null;
        });
      const here = found.params.textDocument.uri;
      const firstPerFile = new Map<string, LspLocation>();
      for (const r of toLocations(refs) as LspLocation[])
        if (r.uri !== here && !firstPerFile.has(r.uri)) firstPerFile.set(r.uri, r);
      const sites = [...firstPerFile.values()].slice(0, MAX_USE_SITES);
      const lists = await Promise.all(
        sites.map((r) =>
          askAt({ textDocument: { uri: r.uri }, position: r.range.start }).catch((e: unknown) => {
            if (ctx.signal?.aborted) throw e;
            return [];
          }),
        ),
      );
      return lists.flat();
    };
    // Implementations in other projects need those projects loaded first (A5 step 3), like
    // references. Skipped when the server already hit its readiness cap.
    let warmingMs = found.server.warmingMs;
    let opened = 0;
    if (kind === "implementation" && warmingMs === undefined && found.symbol !== "") {
      const deps = await ctx.openDependents(handle, found.symbol);
      opened = deps.opened;
      if (!deps.ready) warmingMs = deps.ms;
    }
    let places = await ask();
    if (opened > 0 || (kind === "implementation" && places.length === 0)) {
      for (let i = 0; i < MAX_STABLE_TRIES; i++) {
        const again = await ask();
        const same = again.length === places.length;
        places = again;
        if (same) break;
      }
    }
    const size = pageSize(kind);
    const texts = new Map<string, string>();
    const read = async (shown: readonly Place[]) => {
      for (const p of shown)
        if (!texts.has(p.path)) texts.set(p.path, (await ctx.readText(p.path)) ?? "");
    };
    await read(places.slice(offset, offset + size));
    // A target file edited on disk and not open yet: send it, then ask again.
    const stale = staleFiles(found.server, places.slice(offset, offset + size), texts);
    if (stale.length > 0) {
      for (const path of stale) await handle.sync(path);
      places = await ask();
      texts.clear();
      await read(places.slice(offset, offset + size));
    }
    const targets: DefinitionTarget[] = places.map((p, i) => ({
      ...p,
      lineText: i >= offset && i < offset + size ? lineAt(texts.get(p.path) ?? "", p.line - 1) : "",
    }));
    return {
      text: formatDefinition({
        root: handle.root,
        symbol: found.symbol,
        at: found.at,
        targets,
        kind,
        offset,
        notes: trailer(found.notes, warmingMs),
      }),
    };
  },
};
