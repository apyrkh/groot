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

/** What `groot status` shows; nothing is started for it. */
export interface StatusSnapshot {
  version: string;
  runtime: string;
  runtimeVersion: string;
  /** Home directory, shown as `~` in paths. */
  home?: string;
  /** The workspace root the engines were looked up for. */
  root: string;
  /** The language servers found for `root`. */
  found: ProviderFound[];
}
