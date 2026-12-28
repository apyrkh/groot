import type { Logger } from "../logger";
import type { DiagnosticsPullInput } from "../providers/types";
import type { Runtime } from "../runtime";
import { CancelledError, type LspClient, RequestTimeoutError } from "./client";
import { DiagnosticsCache, type DiagnosticsResult, type LspDiagnostic } from "./diagnostics";
import type { DocumentStore } from "./document-store";
import type { Clock } from "./readiness";
import type { ServerSupervisor } from "./server-supervisor";

export interface DiagnosticsTimeouts {
  /** Diagnostics: quiet time after the first fresh publish, and the wait cap. */
  diagQuietMs: number;
  diagCapMs: number;
}

export interface ServerDiagnosticsDeps {
  clock: Clock;
  logger: Logger;
  providerId: string;
  runtime: Runtime;
  timeouts: DiagnosticsTimeouts;
  /** Read live: a restart replaces the client, the setup and the caps. */
  server: Pick<
    ServerSupervisor,
    "client" | "state" | "caps" | "setup" | "request" | "engineNotice"
  >;
  docs: Pick<DocumentStore, "has" | "version">;
  /** A publish for an open document arrived (before its version check). */
  onOpenDocPublish(): void;
}

/**
 * Diagnostics of one server: standard pull, engine pull, and the push fallback
 * through the `DiagnosticsCache`, which the `publishDiagnostics` handler fills.
 */
export class ServerDiagnostics {
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly providerId: string;
  private readonly runtime: Runtime;
  private readonly timeouts: DiagnosticsTimeouts;
  private readonly server: ServerDiagnosticsDeps["server"];
  private readonly docs: ServerDiagnosticsDeps["docs"];
  private readonly onOpenDocPublish: () => void;
  private readonly diag: DiagnosticsCache;

  constructor(deps: ServerDiagnosticsDeps) {
    this.clock = deps.clock;
    this.logger = deps.logger;
    this.providerId = deps.providerId;
    this.runtime = deps.runtime;
    this.timeouts = deps.timeouts;
    this.server = deps.server;
    this.docs = deps.docs;
    this.onOpenDocPublish = deps.onOpenDocPublish;
    this.diag = new DiagnosticsCache(
      this.clock,
      this.timeouts.diagQuietMs,
      this.timeouts.diagCapMs,
    );
  }

  /** `publishDiagnostics` of a new client. */
  attach(client: LspClient): void {
    client.onNotification("textDocument/publishDiagnostics", (params) => {
      // A late publish of a dead client is old.
      if (client !== this.server.client) return;
      const uri = (params as { uri?: string } | null)?.uri;
      if (!uri?.startsWith("file:")) return;
      let path: string;
      try {
        path = this.runtime.fromFileUri(uri);
      } catch {
        return;
      }
      // Compare by decoded path: servers escape "@" and friends their own way.
      if (!this.docs.has(path)) {
        // Not a document of groot (for example a project config): the engine may read it.
        this.server.engineNotice("textDocument/publishDiagnostics", params);
        return;
      }
      this.onOpenDocPublish();
      const p = params as { version?: unknown; diagnostics?: unknown };
      const v = typeof p.version === "number" ? p.version : undefined;
      // Newer than what we sent: a late publish from before a close and reopen.
      if (v !== undefined && v > (this.docs.version(path) ?? 0)) return;
      this.diag.publish(
        path,
        v,
        Array.isArray(p.diagnostics) ? (p.diagnostics as LspDiagnostic[]) : [],
      );
    });
  }

  /** A `didOpen` or `didChange` was sent: older publishes are stale. */
  noteChange(path: string): void {
    this.diag.noteChange(path);
  }

  /** A `didClose` was sent. */
  drop(path: string): void {
    this.diag.drop(path);
  }

  /** Drops every publish (a new server starts). */
  clear(): void {
    this.diag.clear();
  }

  /**
   * Diagnostics of an open document for `version` or newer. Pulls when the server or
   * engine supports it, else waits for the matching push (see `DiagnosticsCache`).
   */
  async read(path: string, version: number, signal?: AbortSignal): Promise<DiagnosticsResult> {
    const client = this.server.client;
    // Fall back to push only when the server answered; a crash or a shutdown is the error.
    const fallBack = (e: unknown, what: string): void => {
      // A timeout is the answer too: a push wait after it would hide it.
      const stop = e instanceof CancelledError || e instanceof RequestTimeoutError;
      if (stop || client !== this.server.client || this.server.state !== "running") throw e;
      this.logger.debug(`[lsp:${this.providerId}] ${what} failed, using push: ${e}`);
    };
    const setup = this.server.setup;
    const input: DiagnosticsPullInput = {
      request: (m, p) => this.server.request(m, p, signal),
      path,
      uri: this.runtime.toFileUri(path),
    };
    const start = this.clock.now();
    const answer = (items: LspDiagnostic[]) => ({
      items,
      fresh: true,
      ms: this.clock.now() - start,
    });
    const notChecked = await setup?.diagnosticsCheck?.(input);
    if (notChecked) return { ...answer([]), notChecked };
    if (this.server.caps.pullDiagnostics) {
      try {
        const r = await this.server.request<{ kind?: string; items?: LspDiagnostic[] } | null>(
          "textDocument/diagnostic",
          { textDocument: { uri: input.uri } },
          signal,
        );
        if (r?.kind === "full" && Array.isArray(r.items)) return answer(r.items);
      } catch (e) {
        fallBack(e, "pull diagnostics");
      }
    }
    if (setup?.pullDiagnostics) {
      try {
        return answer(await setup.pullDiagnostics(input));
      } catch (e) {
        fallBack(e, "engine pull");
      }
    }
    return this.diag.wait(path, version, signal);
  }
}
