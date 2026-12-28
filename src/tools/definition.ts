import { type ArgSpec, bodyArg } from "../core/args";
import type { LostRequest } from "../core/gaps";
import { gapNotes } from "../core/notes";
import { splitLines } from "../core/position";
import { isInside } from "../core/paths";
import type { ToolContext, ToolSpec } from "../core/tool-core";
import type { ServerHandle } from "../lsp/server-handle";
import {
  extraArg,
  isResult,
  type LspLocation,
  type LspLocationLink,
  type LspPosition,
  locate,
  type Place,
  placeKey,
  positionArgs,
  sendEdited,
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
import { displayPath, identifierAt, lineAt, trailer } from "./format/shared";
import { askStable, softError, UsingProjects } from "./ref-search";

/** The targets as data (`ToolResult.data` of `def`): every place, not one page. */
export interface DefinitionData {
  places: readonly Place[];
}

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

/** Requests sent at once: each one has its own time limit, also while it waits for the others. */
const REQUEST_BATCH = 16;

async function inBatches<T, R>(items: readonly T[], ask: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += REQUEST_BATCH)
    out.push(...(await Promise.all(items.slice(i, i + REQUEST_BATCH).map(ask))));
  return out;
}

const byUse = (a: LspLocation, b: LspLocation) =>
  a.uri === b.uri
    ? a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character
    : a.uri < b.uri
      ? -1
      : 1;

type Params = { textDocument: { uri: string }; position: LspPosition };

interface ImplementationRequests {
  /** Implementations as seen from the declaration and from every use site. */
  ask(): Promise<Place[]>;
  usesOf(params: Params): Promise<LspLocation[]>;
  /** Filled for an engine that answers for one project at a time: a use in each other project. */
  sites: Map<string, Params>;
}

/**
 * The implementations of a symbol. Projects that use it, also under another name, are loaded
 * first, like for references. Then the types that were found are followed in the same way: a class
 * may implement one of them in a project that never names the symbol.
 */
async function implementations(
  ctx: ToolContext,
  handle: ServerHandle,
  projects: UsingProjects,
  start: Params,
  { ask, usesOf, sites }: ImplementationRequests,
): Promise<Place[]> {
  const fromSites = handle.implementationFromUseSites;
  const projectOf = fromSites ? await ctx.projectOf(handle) : undefined;
  // Skipped when the server already hit its readiness cap.
  const search = projects.warmingMs === undefined;
  let opened = search && (await projects.load());
  /** Loads the projects that use the types and notes a use in each; true when any is new. */
  const reach = async (types: readonly Params[]): Promise<boolean> => {
    let news = false;
    for (let load = true; load;) {
      load = false;
      if (!projects.more && !fromSites) break;
      const uses = await inBatches(types, usesOf);
      const all = uses.flat().map((l) => toPlace(ctx, l));
      if (projects.more && (await projects.follow(all))) load = await projects.load();
      opened ||= load;
      news ||= load;
      if (!projectOf) continue;
      for (const [i, { textDocument, position }] of types.entries()) {
        const home = projectOf(ctx.fromFileUri(textDocument.uri));
        // In no stable order: the same places are asked from on every call.
        for (const { uri, range } of (uses[i] ?? []).sort(byUse)) {
          const path = ctx.fromFileUri(uri);
          const project = projectOf(path);
          const key = `${textDocument.uri}:${position.line}:${position.character}→${project}`;
          if (project === home || sites.has(key)) continue;
          // The server answers only for a file that is open.
          if (!handle.isOpen(path)) {
            // Gone since: the request at this place fails then, and the answer says so.
            await handle.open(path).catch(() => {});
          }
          sites.set(key, { textDocument: { uri }, position: range.start });
          news = true;
        }
      }
    }
    return news;
  };

  // Most often nothing new is found, so the first answer is asked for at the same time.
  const [news, first] = await Promise.all([reach([start]), fromSites ? undefined : ask()]);
  let places = first === undefined || news ? await ask() : first;
  if (opened || places.length === 0) places = await askStable(ask, (a) => a.length, places);
  if (!search) return places;

  const { declaresType } = handle.provider;
  const followed = new Set<string>();
  for (let news = true; news && declaresType;) {
    news = false;
    if (!projects.more && !fromSites) break;
    const types: Params[] = [];
    let named = false;
    for (const p of places) {
      if (p.external || followed.has(placeKey(p)) || !isInside(p.path, handle.root)) continue;
      followed.add(placeKey(p));
      const line = lineAt((await ctx.readText(p.path)) ?? "", p.line - 1);
      if (!declaresType(line.slice(0, p.column - 1))) continue;
      named = projects.add(identifierAt(line, p.column - 1, "")) || named;
      types.push({
        textDocument: { uri: ctx.toFileUri(p.path) },
        position: { line: p.line - 1, character: p.column - 1 },
      });
    }
    if (named && projects.more) news = await projects.load();
    if (types.length > 0) news = (await reach(types)) || news;
    if (news) places = await askStable(ask, (a) => a.length);
  }
  return places;
}

export const definitionTool: ToolSpec = {
  name: "def",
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
    const { symbol } = found;
    const { handle } = found.server;
    if (kind === "type" && !handle.caps.typeDefinition)
      return { text: NO_SUPPORT.type as string, isError: true };
    if (kind === "implementation" && !handle.caps.implementation)
      return { text: NO_SUPPORT.implementation as string, isError: true };
    const askAt = async (params: typeof found.params) => {
      const raw = await handle.request<unknown>(METHODS[kind], params, ctx.signal);
      return toLocations(raw as LspLocation | LspLocationLink | null).map((l) => toPlace(ctx, l));
    };
    /** Requests of an implementation search that failed: they cost a part of the answer. */
    const lost = new Set<LostRequest>();
    // Use sites to ask from as well, for engines that need it.
    const sites = new Map<string, typeof found.params>();
    const ask = async () => {
      const lists = await Promise.all([
        askAt(found.params),
        inBatches([...sites.values()], (p) =>
          askAt(p).catch((e: unknown) => {
            softError(ctx, e);
            lost.add("the implementations in another project");
            return [];
          }),
        ).then((found) => found.flat()),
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
    const usesOf = async (params: typeof found.params): Promise<LspLocation[]> => {
      if (!handle.caps.references) return [];
      // includeDeclaration: true, because the server's false depends on where it is asked (see
      // refs).
      const refs = await handle
        .request<LspLocation[] | null>(
          "textDocument/references",
          { ...params, context: { includeDeclaration: true } },
          ctx.signal,
        )
        .catch((e: unknown) => {
          softError(ctx, e);
          lost.add("the references");
          return null;
        });
      return toLocations(refs) as LspLocation[];
    };
    let projects: UsingProjects | undefined;
    let places: Place[];
    if (kind === "implementation" && found.symbol !== "") {
      projects = new UsingProjects(ctx, handle, found.symbol);
      projects.warmingMs = found.server.warmingMs;
      places = await implementations(ctx, handle, projects, found.params, { ask, usesOf, sites });
    } else places = await ask();
    // Targets without a name (a TS `return {`) are not implementations an agent looks for.
    let nameless = 0;
    const rule = handle.provider.namelessImplementations;
    const keep = async (found: Place[]): Promise<Place[]> => {
      if (kind !== "implementation" || !rule) return found;
      const lines = new Map<string, readonly string[] | undefined>();
      for (const p of found) {
        if (p.external || lines.has(p.path)) continue;
        const text = await ctx.readText(p.path);
        lines.set(p.path, text === undefined ? undefined : splitLines(text));
      }
      const all = found.filter((p) => {
        const src = lines.get(p.path);
        return !(src && handle.provider.onlyHoldsType?.(src, p.line - 1, p.column - 1, symbol));
      });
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
    // A target file edited on disk meanwhile: send it, then ask again.
    const stale = await staleFiles(ctx, found.server, places.slice(offset, offset + size), texts);
    if (stale.length > 0) {
      await sendEdited(ctx, found, stale);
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
          projects ? undefined : found.server.warmingMs,
        ).concat(
          projects
            ? gapNotes(await projects.gaps(lost, places), (p) =>
                displayPath(ctx.base(handle.root), p),
              )
            : [],
        ),
      }),
      data: { places } satisfies DefinitionData,
    };
  },
};
