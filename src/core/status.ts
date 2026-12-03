export type ServerState = "ready" | "warming" | "importing" | "starting" | "restarting" | "failed";

/** What `groot_status` shows for one language server. Neutral: no language details. */
export interface ServerStatus {
  /** Provider id. */
  language: string;
  root: string;
  /** Set for a server with a purpose (for example `diagnostics`), shown after the engine. */
  purpose?: string;
  engine: string;
  detail?: string;
  state: ServerState;
  /** Set when `state` is `warming`: ms since the server last became busy. */
  warmingMs?: number;
  /** Set when `state` is `importing`: ms since the server started. */
  importingMs?: number;
  /** With `importing`: the import passed the provider's ceiling. */
  importStuck?: boolean;
  /** Process-tree RSS in bytes; missing when it cannot be measured. */
  rssBytes?: number;
  openDocs: number;
  /** Ms since the last use; missing while a call uses the server. */
  idleMs?: number;
}

/** Why a server was stopped (dispose and a replaced failed server are not recorded). */
export type StopReason =
  | { kind: "idle" }
  | { kind: "memory"; budgetBytes: number }
  | { kind: "cap"; limit: number };

/** A server stopped for idle time or by the server budget. */
export interface StoppedStatus {
  language: string;
  root: string;
  purpose?: string;
  engine: string;
  /** Ms since the stop. */
  ageMs: number;
  reason: StopReason;
}

export interface StatusSnapshot {
  version: string;
  pid: number;
  runtime: string;
  runtimeVersion: string;
  /** Home directory, shown as `~` in roots. */
  home?: string;
  servers: ServerStatus[];
  /** The last stopped servers, newest first. */
  stopped?: StoppedStatus[];
}
