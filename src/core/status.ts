export type ServerState = "ready" | "warming" | "starting" | "restarting" | "failed";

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

/** One engine of a provider as `groot status` shows it: found where, or not found. */
/** `parser`: the grammar of a structure-only language (no server). */
export type EngineFound = { name: string; role?: "first" | "fallback" | "parser" } & (
  | { found: true; source: string; path: string; detail?: string }
  | {
      found: false;
      checked: string[];
      install?: string;
      /** One line: why the search failed (a thrown error); `checked` is then empty. */
      error?: string;
    }
);

/** The engines of one language for the root, in the order groot tries them. */
export interface ProviderFound {
  /** Display name of the language. */
  label: string;
  /** Environment settings that change the choice, as `NAME=value`. */
  settings: string[];
  engines: EngineFound[];
  /** True for a language groot reads only the structure of, with its own parser. */
  structureOnly?: boolean;
  /** Set for an extra server: the requests it is asked for, and whether the env turned it off. */
  extra?: { requests: string[]; off: boolean };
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
  /** True in a one-shot process (the shell): no session facts, no pid. */
  oneShot?: boolean;
  /** The workspace root the engines below were looked up for. */
  root?: string;
  /** The language servers found for `root`; nothing was started to find them. */
  found?: ProviderFound[];
}
