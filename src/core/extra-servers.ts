import type { Logger } from "../logger";
import type { Clock } from "../lsp/readiness";
import type { ServerHandle } from "../lsp/server-handle";
import type {
  EngineContext,
  EngineLocation,
  ExtraRequest,
  ExtraServer,
  LanguageProvider,
} from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, join } from "./paths";
import type { Lease, ProviderRegistry } from "./registry";

/**
 * The time an extra server gets for its start (with the first open of the file), and again for
 * each request. Missed: it is killed and its answer left out. See design.md of `extra-servers`.
 */
export const EXTRA_DEADLINE_MS = 1000;

/** Deadlines missed in a row after which a server is not asked again for a root in this process. */
export const EXTRA_MAX_MISSES = 2;

const METHODS: Record<ExtraRequest, string> = {
  definition: "textDocument/definition",
  hover: "textDocument/hover",
};

const DECLARED: Record<ExtraRequest, "definition" | "hover"> = {
  definition: "definition",
  hover: "hover",
};

/** A declaration and the provider the registry runs it as. */
export interface ExtraEntry {
  decl: ExtraServer;
  provider: LanguageProvider;
  /** Deadlines missed in a row, per root; at `EXTRA_MAX_MISSES` the root asks it no more. */
  misses: Map<string, number>;
}

/**
 * The provider of an extra server: one engine that finds its binary, ready after `initialize`,
 * and the language id of a file from the language provider that claims it. Never claims a file
 * for `providerFor`: it is not in the core's provider list.
 */
export function extraEntry(
  decl: ExtraServer,
  languageIdOf: (path: string) => string | undefined,
): ExtraEntry {
  const provider: LanguageProvider = {
    id: decl.name,
    label: decl.label,
    extensions: decl.extensions,
    rootMarkers: [],
    projectMarkers: [],
    ignoredDirs: [],
    readiness: { quietMs: 0, capMs: 0 },
    engineLinks: [],
    languageIdFor: (path) =>
      decl.extensions.includes(extname(path)) ? languageIdOf(path) : undefined,
    projectKey: () => "",
    engines: async () => [
      {
        id: decl.name,
        name: decl.command,
        locate: (ctx) => locateExtra(ctx, decl),
        async prepare(ctx) {
          const loc = await locateExtra(ctx, decl);
          if (!loc.found) throw new Error(`${decl.command} not found`);
          return {
            command: loc.path,
            args: [...decl.args],
            configuration: () => null,
            readiness: "initialize",
          };
        },
      },
    ],
  };
  return { decl, provider, misses: new Map() };
}

/** The root's `node_modules/.bin`, then PATH. Starts nothing and never throws. */
export async function locateExtra(
  ctx: Pick<EngineContext, "root" | "runtime">,
  decl: ExtraServer,
): Promise<EngineLocation> {
  const local = join(ctx.root, "node_modules", ".bin", decl.command);
  if (await ctx.runtime.exists(local).catch(() => false))
    return { found: true, source: "project", path: local };
  const onPath = await ctx.runtime.which(decl.command).catch(() => undefined);
  if (onPath) return { found: true, source: "PATH", path: onPath };
  return { found: false, checked: ["node_modules/.bin", "PATH"], install: decl.install };
}

/** One answer of an extra server. */
export interface ExtraAnswer {
  server: string;
  result: unknown;
}

/** The answers of the extra servers asked, and a note for each one that was late or failed. */
export interface ExtraAnswers {
  answers: ExtraAnswer[];
  notes: string[];
}

export const NO_EXTRA: ExtraAnswers = { answers: [], notes: [] };

export interface ExtraCallDeps {
  registry: ProviderRegistry;
  runtime: Runtime;
  logger: Logger;
  clock: Clock;
  entries: readonly ExtraEntry[];
  request: ExtraRequest;
  /** Root of the language server that serves the file. */
  root: string;
  /** Real path of the file, and its text as the language server has it. */
  path: string;
  text: string;
  signal: AbortSignal;
  /** Called with each lease, to release it when the call ends. */
  onLease(lease: Lease): void;
  deadlineMs?: number;
}

type Outcome<T> = { ok: T } | { late: true } | { failed: string };

const firstLine = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).split("\n")[0]?.trim() || "error";

/**
 * Starts the extra servers that a request at a place of this file may ask, at once (in parallel
 * with the language server's wait), and returns how to ask them. Servers that are not wanted for
 * this file or not found start nothing and say nothing.
 */
export function startExtras(deps: ExtraCallDeps): (params: unknown) => Promise<ExtraAnswers> {
  const ms = deps.deadlineMs ?? EXTRA_DEADLINE_MS;
  const ext = extname(deps.path);
  const asked = deps.entries.filter(
    (e) =>
      e.decl.requests.includes(deps.request) &&
      e.decl.extensions.includes(ext) &&
      (e.decl.wants?.(deps.text) ?? true) &&
      (e.misses.get(deps.root) ?? 0) < EXTRA_MAX_MISSES,
  );
  /** `work` with the deadline; a miss kills the server (only the one this call holds). */
  const timed = <T>(
    e: ExtraEntry,
    work: Promise<T>,
    held: () => ServerHandle | undefined,
  ): Promise<Outcome<T>> =>
    new Promise((resolve) => {
      const timer = deps.clock.setTimeout(() => {
        deps.registry.kill(e.provider, deps.root, held());
        e.misses.set(deps.root, (e.misses.get(deps.root) ?? 0) + 1);
        resolve({ late: true });
      }, ms);
      work.then(
        (ok) => {
          deps.clock.clearTimeout(timer);
          resolve({ ok });
        },
        (err: unknown) => {
          deps.clock.clearTimeout(timer);
          resolve({ failed: firstLine(err) });
        },
      );
    });
  const started = asked.map(async (e) => {
    const loc = await locateExtra({ root: deps.root, runtime: deps.runtime }, e.decl);
    if (!loc.found) return { ok: undefined } as const;
    let held: ServerHandle | undefined;
    return timed(
      e,
      (async (): Promise<ServerHandle | undefined> => {
        const lease = await deps.registry.acquireFor(e.provider, deps.root, deps.path);
        held = lease.handle;
        deps.onLease(lease);
        if (!lease.handle.caps[DECLARED[deps.request]]) return undefined;
        await lease.handle.sync(deps.path);
        return lease.handle;
      })(),
      () => held,
    );
  });
  // A call that never asks (an error before the request) must not leave a rejection unhandled.
  for (const s of started) s.catch(() => {});
  const secs = ms / 1000;
  return async (params) => {
    const out: ExtraAnswers = { answers: [], notes: [] };
    const results = await Promise.all(
      asked.map(async (e, i): Promise<Outcome<unknown> | undefined> => {
        const start = await (started[i] as Promise<Outcome<ServerHandle | undefined>>).catch(
          (err: unknown) => ({ failed: firstLine(err) }),
        );
        if (!("ok" in start)) return start;
        const handle = start.ok;
        if (!handle) return undefined;
        const r = await timed(
          e,
          handle.request(METHODS[deps.request], params, deps.signal),
          () => handle,
        );
        if ("ok" in r) e.misses.delete(deps.root);
        return r;
      }),
    );
    if (deps.signal.aborted) return out;
    results.forEach((r, i) => {
      const name = (asked[i] as ExtraEntry).decl.name;
      if (!r) return;
      if ("ok" in r) out.answers.push({ server: name, result: r.ok });
      else if ("late" in r) {
        const stopped = ((asked[i] as ExtraEntry).misses.get(deps.root) ?? 0) >= EXTRA_MAX_MISSES;
        out.notes.push(
          stopped
            ? `(${name} did not answer in ${secs} s, ${EXTRA_MAX_MISSES} times in a row: its answer is not included, and groot does not ask it again until it restarts)`
            : `(${name} did not answer in ${secs} s: its answer is not included)`,
        );
      } else {
        deps.logger.warn(`[lsp:${name}] ${r.failed}`);
        out.notes.push(`(${name} failed: ${r.failed}; its answer is not included)`);
      }
    });
    return out;
  };
}
