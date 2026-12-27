import { type ArgSpec, bodyArg } from "../core/args";
import { splitLines } from "../core/position";
import type { ToolSpec } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import {
  extraArg,
  isResult,
  type LspLocation,
  type LspLocationLink,
  locate,
  type Place,
  placeKey,
  positionArgs,
  staleFiles,
  toLocations,
  toPlace,
} from "./common";
import { pickBody, placeRanges, structureBody, symbolSpans } from "./enclosing";
import {
  type DefinitionKind,
  type DefinitionTarget,
  formatDefinition,
  pageSize,
  SIGNATURE_MAX_LINES,
} from "./format/definition";
import { lineAt, trailer } from "./format/shared";

/** The targets as data (`ToolResult.data` of `lsp_definition`): every place, not one page. */
export interface DefinitionData {
  places: readonly Place[];
}

const MAX_STABLE_TRIES = 3;
const MAX_USE_SITES = 8;

const KINDS = ["definition", "type", "implementation"] as const;

const definitionArgs: readonly ArgSpec[] = [
  {
    name: "kind",
    type: "string",
    enum: KINDS,
    default: "definition",
  },
  {
    name: "offset",
    flag: "offset",
    type: "integer",
    min: 0,
    default: 0,
  },
  bodyArg,
  extraArg,
];

const METHODS: Record<DefinitionKind, string> = {
  definition: "textDocument/definition",
  type: "textDocument/typeDefinition",
  implementation: "textDocument/implementation",
};

const NO_SUPPORT: Record<DefinitionKind, string | undefined> = {
  definition: undefined,
  type: "this language server has no type definition support; use groot hover",
  implementation: "this language server has no implementation support; use groot refs",
};

const byPlace = (a: Place, b: Place) =>
  a.path === b.path ? a.line - b.line || a.column - b.column : a.path < b.path ? -1 : 1;

const byPosition = (
  a: { line: number; character: number },
  b: { line: number; character: number },
) => a.line - b.line || a.character - b.character;

export const definitionTool: ToolSpec = {
  name: "lsp_definition",
  args: [...positionArgs, ...definitionArgs],
  async run(ctx, args) {
    const kind = args.kind as DefinitionKind;
    const offset = args.offset as number;
    const found = await locate(
      ctx,
      args,
      args.extra === true && kind === "definition" ? "definition" : undefined,
    );
    if (isResult(found)) return found;
    // Asked in parallel with the language server; nothing when no extra server was started.
    const extra = found.server.askExtra(found.params);
    const { handle } = found.server;
    if (kind === "type" && !handle.caps.typeDefinition)
      return { text: NO_SUPPORT.type as string, isError: true };
    if (kind === "implementation" && !handle.caps.implementation)
      return { text: NO_SUPPORT.implementation as string, isError: true };
    const askAt = async (params: typeof found.params) => {
      const raw = await handle.request<unknown>(METHODS[kind], params, ctx.signal);
      return toLocations(raw as LspLocation | LspLocationLink | null).map((l) => toPlace(ctx, l));
    };
    // Use sites to ask from as well, for engines that need it (set below, once per call).
    let sites: (typeof found.params)[] = [];
    const ask = async () => {
      const lists = await Promise.all([
        askAt(found.params),
        ...sites.map((p) =>
          askAt(p).catch((e: unknown) => {
            if (ctx.signal?.aborted || e instanceof RequestTimeoutError) throw e;
            return [];
          }),
        ),
      ]);
      const seen = new Set<string>();
      const places = lists.flat().filter((p) => {
        const k = placeKey(p);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      // Servers answer implementations in no stable order.
      return kind === "implementation" ? places.sort(byPlace) : places;
    };
    // The first use in each other file, sorted so that the same files are picked on every call
    // (paging). includeDeclaration: true, because the server's false depends on where it is
    // asked (see lsp_references).
    const useSites = async (): Promise<(typeof found.params)[]> => {
      if (!handle.caps.references) return [];
      const refs = await handle
        .request<LspLocation[] | null>(
          "textDocument/references",
          { ...found.params, context: { includeDeclaration: true } },
          ctx.signal,
        )
        .catch((e: unknown) => {
          if (ctx.signal?.aborted || e instanceof RequestTimeoutError) throw e;
          return null;
        });
      const here = ctx.fromFileUri(found.params.textDocument.uri);
      const firstPerFile = new Map<string, { path: string; site: typeof found.params }>();
      for (const r of toLocations(refs) as LspLocation[]) {
        const path = ctx.fromFileUri(r.uri);
        const site = { textDocument: { uri: r.uri }, position: r.range.start };
        const old = firstPerFile.get(path);
        if (path === here) continue;
        if (!old || byPosition(site.position, old.site.position) < 0)
          firstPerFile.set(path, { path, site });
      }
      return [...firstPerFile.values()]
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
        .slice(0, MAX_USE_SITES)
        .map((s) => s.site);
    };
    // Implementations in other projects need those projects loaded first, like
    // references. Skipped when the server already hit its readiness cap.
    let warmingMs = found.server.warmingMs;
    let opened = 0;
    if (kind === "implementation" && warmingMs === undefined && found.symbol !== "") {
      const deps = await ctx.openDependents(handle, found.symbol);
      opened = deps.opened;
      if (!deps.ready) warmingMs = deps.ms;
    }
    if (kind === "implementation" && handle.implementationFromUseSites) sites = await useSites();
    let places = await ask();
    if (opened > 0 || (kind === "implementation" && places.length === 0)) {
      for (let i = 0; i < MAX_STABLE_TRIES; i++) {
        const again = await ask();
        const same = again.length === places.length;
        places = again;
        if (same) break;
      }
    }
    // Targets without a name (a TS `return {`) are not implementations an agent looks for.
    let nameless = 0;
    const rule = handle.provider.namelessImplementations;
    const keep = async (all: Place[]): Promise<Place[]> => {
      if (kind !== "implementation" || !rule) return all;
      const lines = new Map<string, readonly string[] | undefined>();
      for (const p of all) {
        if (p.external || lines.has(p.path)) continue;
        const text = await ctx.readText(p.path);
        lines.set(p.path, text === undefined ? undefined : splitLines(text));
      }
      const members = all.filter((p) => {
        const src = lines.get(p.path);
        return src !== undefined && rule.needsRanges(src, p.line - 1, p.column - 1);
      });
      const ranges = await placeRanges(ctx, handle, members);
      const kept = all.filter((p) => {
        const src = lines.get(p.path);
        return !(src && rule.test(src, p.line - 1, p.column - 1, ranges.get(placeKey(p))));
      });
      nameless = all.length - kept.length;
      return kept;
    };
    places = await keep(places);
    // Places of every server, merged by place: the language server's first.
    const own = handle.provider.label.toLowerCase();
    const extras = await extra;
    const servers = new Map<string, string[]>();
    const merge = (main: Place[]): Place[] => {
      servers.clear();
      for (const p of main) servers.set(placeKey(p), [own]);
      const out = [...main];
      for (const a of extras.answers) {
        for (const loc of toLocations(a.result)) {
          const p = toPlace(ctx, loc as LspLocation | LspLocationLink);
          const names = servers.get(placeKey(p));
          if (names) {
            if (!names.includes(a.server)) names.push(a.server);
            continue;
          }
          servers.set(placeKey(p), [a.server]);
          out.push(p);
        }
      }
      return out;
    };
    places = merge(places);
    const ownPlace = (p: Place) => servers.get(placeKey(p))?.includes(own) === true;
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
      places = merge(await keep(await ask()));
      texts.clear();
      await read(places.slice(offset, offset + size));
    }
    // Labels only when places of more than one server are listed.
    const labelled = new Set([...servers.values()].flat()).size > 1;
    const targets: DefinitionTarget[] = places.map((p, i) => ({
      ...p,
      lineText: i >= offset && i < offset + size ? lineAt(texts.get(p.path) ?? "", p.line - 1) : "",
      ...(labelled ? { servers: servers.get(placeKey(p)) ?? [] } : {}),
    }));
    const shown = places.slice(offset, offset + size);
    const body =
      args.body === true && shown.length > 0 ? await pickBody(ctx, handle, shown) : undefined;
    if (body?.index !== undefined) {
      // The row names the symbol whose lines it shows (an overload's implementation).
      const t = targets[offset + body.index] as DefinitionTarget;
      t.body = body.body;
      t.line = body.place.line;
      t.column = body.place.column;
    }
    // A place of an extra server in a file only groot's own parse reads (a CSS rule): its
    // enclosing entry. The language server's places keep the output they had without extras.
    let parsedBodies = 0;
    if (args.body === true) {
      for (let i = offset; i < Math.min(targets.length, offset + size); i++) {
        const t = targets[i] as DefinitionTarget;
        if (t.body || t.external || ownPlace(places[i] as Place)) continue;
        const b = await structureBody(ctx, t.path, t.line);
        if (!b) continue;
        t.body = b;
        parsedBodies++;
      }
    }
    // Without a body: each shown target's symbol lines and its signature.
    if (args.body !== true && kind !== "implementation" && shown.length > 0) {
      const spans = await symbolSpans(ctx, handle, shown);
      for (const [i, span] of spans.entries()) {
        if (!span) continue;
        const t = targets[offset + i] as DefinitionTarget;
        const from = splitLines(texts.get(t.path) ?? "").slice(
          t.line - 1,
          Math.min(span.endLine, t.line - 1 + SIGNATURE_MAX_LINES),
        );
        if (from.length === 0) continue;
        const sig = handle.provider.signatureLines?.(from, SIGNATURE_MAX_LINES) ?? {
          count: 1,
          open: false,
        };
        t.signature = { ...span, lines: from.slice(0, sig.count), open: sig.open };
      }
    }
    return {
      text: formatDefinition({
        root: ctx.base(handle.root),
        symbol: found.symbol,
        at: found.at,
        targets,
        kind,
        offset,
        ...(body?.index === undefined && body && parsedBodies === 0 ? { noBody: body.none } : {}),
        notes: trailer(
          [
            ...found.notes,
            ...(nameless > 0 && rule
              ? [`(${nameless} ${rule.label}${nameless === 1 ? "" : "s"} without a name left out)`]
              : []),
            ...extras.notes,
          ],
          warmingMs,
          ctx.oneShot,
        ),
      }),
      data: { places } satisfies DefinitionData,
    };
  },
};
