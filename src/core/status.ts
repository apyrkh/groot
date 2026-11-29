export type ServerState = "ready" | "warming" | "starting" | "restarting" | "failed";

/** What `groot_status` shows for one language server. Neutral: no language details. */
export interface ServerStatus {
  /** Provider id. */
  language: string;
  root: string;
  engine: string;
  detail?: string;
  state: ServerState;
  /** Set when `state` is `warming`: ms since the server last became busy. */
  warmingMs?: number;
  /** Process-tree RSS in bytes; missing when it cannot be measured. */
  rssBytes?: number;
  openDocs: number;
  /** Ms since the last use; missing while a call uses the server. */
  idleMs?: number;
}

export interface StatusSnapshot {
  version: string;
  pid: number;
  runtime: string;
  runtimeVersion: string;
  /** Home directory, shown as `~` in roots. */
  home?: string;
  servers: ServerStatus[];
}
