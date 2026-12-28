import { encodeMessage, FrameDecoder } from "./framing";

/** Minimal byte pipe; a spawned process or an in-memory pipe fits. */
export interface LspIo {
  write(bytes: Uint8Array): Promise<void>;
  onData(cb: (chunk: Uint8Array) => void): void;
}

export class LspError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "LspError";
  }
}

export class CancelledError extends Error {
  constructor() {
    super("cancelled");
    this.name = "CancelledError";
  }
}

/** A request got no answer in time and was cancelled. The message is shown to the agent. */
export class RequestTimeoutError extends Error {
  constructor(
    readonly method: string,
    readonly ms: number,
  ) {
    super(
      `${method} timed out after ${ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`}; the server may be overloaded or stuck. A new command starts from nothing: if it is slow too, use a text search.`,
    );
    this.name = "RequestTimeoutError";
  }
}

export const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

type Handler = (params: unknown) => unknown | Promise<unknown>;

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  cleanup(): void;
}

interface RpcMessage {
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** JSON-RPC over an LSP byte pipe: requests with cancel, notifications, server requests. */
export class LspClient {
  private nextId = 1;
  private readonly pending = new Map<number | string, Pending>();
  private readonly requestHandlers = new Map<string, Handler>();
  private readonly notificationHandlers = new Map<string, (params: unknown) => void>();
  private fallbackNotification: (method: string, params: unknown) => void = () => {};
  private readonly decoder: FrameDecoder;
  private writeChain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly io: LspIo,
    private readonly onProtocolError: (error: Error) => void = () => {},
  ) {
    this.decoder = new FrameDecoder(onProtocolError);
    io.onData((chunk) => this.receive(chunk));
  }

  /** Answers a server-to-client request. Unknown methods get -32601. */
  onRequest(method: string, handler: Handler): void {
    this.requestHandlers.set(method, handler);
  }

  onNotification(method: string, handler: (params: unknown) => void): void {
    this.notificationHandlers.set(method, handler);
  }

  /** Called for notifications that have no own handler. */
  onOtherNotification(handler: (method: string, params: unknown) => void): void {
    this.fallbackNotification = handler;
  }

  notify(method: string, params?: unknown): void {
    this.send({ jsonrpc: "2.0", method, params }).catch(() => {});
  }

  request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T> {
    if (this.closed) return Promise.reject(new Error("connection closed"));
    if (signal?.aborted) return Promise.reject(new CancelledError());
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        if (!this.pending.delete(id)) return;
        this.notify("$/cancelRequest", { id });
        reject(new CancelledError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        cleanup: () => signal?.removeEventListener("abort", onAbort),
      });
      this.send({ jsonrpc: "2.0", id, method, params }).catch((e: unknown) => {
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        p.cleanup();
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }

  /** Fails every request in flight, for example when the server crashed. */
  failPending(error: Error): void {
    for (const [id, p] of this.pending) {
      this.pending.delete(id);
      p.cleanup();
      p.reject(error);
    }
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  /** Stops accepting requests and fails the ones in flight. */
  close(error: Error = new Error("connection closed")): void {
    this.closed = true;
    this.failPending(error);
  }

  private send(message: object): Promise<void> {
    const bytes = encodeMessage(message);
    // One write at a time keeps messages whole and in order.
    const next = this.writeChain.then(() => this.io.write(bytes));
    this.writeChain = next.catch(() => {});
    return next;
  }

  private receive(chunk: Uint8Array): void {
    let messages: unknown[];
    try {
      messages = this.decoder.push(chunk);
    } catch (e) {
      this.onProtocolError(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    for (const m of messages) this.dispatch(m as RpcMessage);
  }

  private dispatch(msg: RpcMessage): void {
    if (msg.method !== undefined) {
      if (msg.id !== undefined && msg.id !== null) void this.serveRequest(msg);
      else {
        // A bad notification must never escape into the stdout data callback.
        try {
          const h = this.notificationHandlers.get(msg.method);
          if (h) h(msg.params);
          else this.fallbackNotification(msg.method, msg.params);
        } catch (e) {
          this.onProtocolError(e instanceof Error ? e : new Error(String(e)));
        }
      }
      return;
    }
    if (msg.id === undefined || msg.id === null) return;
    const p = this.pending.get(msg.id);
    if (!p) return; // cancelled or unknown
    this.pending.delete(msg.id);
    p.cleanup();
    if (msg.error) p.reject(new LspError(msg.error.code, msg.error.message, msg.error.data));
    else p.resolve(msg.result ?? null);
  }

  private async serveRequest(msg: RpcMessage): Promise<void> {
    const id = msg.id as number | string;
    const handler = this.requestHandlers.get(msg.method as string);
    if (!handler) {
      await this.send({
        jsonrpc: "2.0",
        id,
        error: { code: METHOD_NOT_FOUND, message: `Method not found: ${msg.method}` },
      }).catch(() => {});
      return;
    }
    try {
      const result = (await handler(msg.params)) ?? null;
      await this.send({ jsonrpc: "2.0", id, result }).catch(() => {});
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.send({
        jsonrpc: "2.0",
        id,
        error: { code: INTERNAL_ERROR, message },
      }).catch(() => {});
    }
  }
}
