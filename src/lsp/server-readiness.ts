import type { EngineSetup } from "../providers/types";
import type { ServerCaps } from "./caps";
import { CancelledError, type LspClient, LspError } from "./client";
import { PullReadiness } from "./pull-readiness";
import { type Clock, Readiness, type ReadinessResult, type ReadinessTracker } from "./readiness";
import type { ServerSupervisor } from "./server-supervisor";
import { SignalReadiness } from "./signal-readiness";

/** Readiness pulls asked again after a "busy, ask again" error. */
const PULL_RETRIES = 3;

export interface ServerReadinessDeps {
  clock: Clock;
  /** The provider's quiet time and wait cap. */
  quietMs: number;
  capMs: number;
  toFileUri(path: string): string;
  /** Read live: a restart replaces the client. */
  server: Pick<ServerSupervisor, "client" | "launchedAt">;
}

/**
 * Readiness of one server: the strategy (quiet rule or pull rule), the readiness pulls
 * after `didOpen`, the `$/progress` handler and the wait.
 */
export class ServerReadiness {
  private readonly clock: Clock;
  private readonly capMs: number;
  private readonly quietMs: number;
  private readonly toFileUri: (path: string) => string;
  private readonly server: Pick<ServerSupervisor, "client" | "launchedAt">;
  private _tracker: ReadinessTracker;
  /** Set when the engine uses the pull-diagnostics readiness strategy. */
  private pullReadiness: PullReadiness | undefined;
  /** Set when the engine uses the ready-signal strategy. */
  private signalReadiness: SignalReadiness | undefined;
  /** The ready signal came before `choose` made the tracker. */
  private earlySignal = false;

  constructor(deps: ServerReadinessDeps) {
    this.clock = deps.clock;
    this.capMs = deps.capMs;
    this.quietMs = deps.quietMs;
    this.toFileUri = deps.toFileUri;
    this.server = deps.server;
    this._tracker = new Readiness(deps.quietMs, this.clock);
  }

  /** The engine's readiness strategy; `Readiness` until `choose` picks another. */
  get tracker(): ReadinessTracker {
    return this._tracker;
  }

  /** True when the engine has the ready-signal strategy. */
  get signalled(): boolean {
    return this.signalReadiness !== undefined;
  }

  /** Picks the strategy after the first `initialize`. */
  choose(setup: EngineSetup, caps: ServerCaps, fresh = false): void {
    if (fresh) {
      // A switch to another engine (see `ServerSupervisor`): start from the default again.
      this.signalReadiness = undefined;
      this.pullReadiness = undefined;
      this.earlySignal = false;
      this._tracker = new Readiness(this.quietMs, this.clock);
    }
    if (setup.readySignal) {
      this.signalReadiness = new SignalReadiness(this.clock, this.server.launchedAt);
      if (this.earlySignal) this.signalReadiness.signal();
      this._tracker = this.signalReadiness;
    } else if (setup.readiness === "pull-diagnostics" && caps.pullDiagnostics) {
      this.pullReadiness = new PullReadiness(this.clock);
      this._tracker = this.pullReadiness;
    }
  }

  /** `$/progress` of a new client. */
  attach(client: LspClient, setup: EngineSetup): void {
    const ready = setup.readySignal;
    if (ready) {
      client.onNotification(ready.method, (params) => {
        if (client !== this.server.client || !ready.test(params)) return;
        if (this.signalReadiness) this.signalReadiness.signal();
        else this.earlySignal = true;
      });
    }
    const requestTokens = new Set<string>();
    client.onNotification("$/progress", (params) => {
      // A late message of a dead client must not keep the new server busy.
      if (client !== this.server.client) return;
      const p = params as {
        token?: string | number;
        value?: { kind?: string; title?: string };
      } | null;
      const kind = p?.value?.kind;
      if (p?.token === undefined) return;
      // Progress of one request (an engine can name it by its title) says nothing about loading.
      const key = String(p.token);
      if (kind === "begin" && setup.ignoreProgress?.(p.value?.title)) requestTokens.add(key);
      if (requestTokens.has(key)) {
        if (kind === "end") requestTokens.delete(key);
        return;
      }
      if (kind === "begin" || kind === "report" || kind === "end") {
        this._tracker.onProgress(p.token, kind);
      }
    });
  }

  /** Readiness bookkeeping for a document just opened. */
  opened(path: string): void {
    const pull = this.pullReadiness;
    const client = this.server.client;
    if (!pull) {
      this._tracker.noteOpen();
      return;
    }
    if (!client) return;
    const token = pull.beginPull();
    // A pull that never gets an answer must not keep the server busy for every later call.
    // At the cap it is cancelled too, so the request does not stay pending for good.
    const cap = new AbortController();
    const timer = this.clock.setTimeout(() => {
      pull.endPull(token);
      cap.abort();
    }, this.capMs);
    const done = () => {
      this.clock.clearTimeout(timer);
      pull.endPull(token);
    };
    const ask = (retries: number): void => {
      client
        .request(
          "textDocument/diagnostic",
          { textDocument: { uri: this.toFileUri(path) } },
          cap.signal,
        )
        .then(done, (e: unknown) => {
          // "Busy, ask again" is not an answer yet (ServerCancelled, ContentModified).
          const busy = e instanceof LspError && (e.code === -32802 || e.code === -32801);
          if (busy && retries > 0 && client === this.server.client) ask(retries - 1);
          else done();
        });
    };
    ask(PULL_RETRIES);
  }

  /** A publish for an open document. */
  onDiagnostics(): void {
    this._tracker.onDiagnostics();
  }

  /** Drops the old server's progress and pulls. */
  reset(): void {
    this.earlySignal = false;
    this._tracker.reset();
  }

  /**
   * Waits for readiness up to the provider's cap, or `capMs` when given. Rejects with
   * CancelledError on abort.
   */
  async wait(signal?: AbortSignal, capMs = this.capMs): Promise<ReadinessResult> {
    const wait = this._tracker.waitReady(capMs);
    if (!signal) return wait;
    if (signal.aborted) throw new CancelledError();
    return new Promise<ReadinessResult>((resolve, reject) => {
      const onAbort = () => reject(new CancelledError());
      signal.addEventListener("abort", onAbort, { once: true });
      wait.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  }
}
