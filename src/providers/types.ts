import type { Logger } from "../logger";
import type { Runtime } from "../runtime";

/** Provider-owned readiness numbers; the rule itself lives in `lsp/readiness`. */
export interface ReadinessConfig {
  quietMs: number;
  capMs: number;
}

export interface EngineContext {
  /** Realpath of the workspace root of this server. */
  root: string;
  runtime: Runtime;
  logger: Logger;
}

/** Everything the lifecycle code needs to start one server. */
export interface EngineSetup {
  command: string;
  args: string[];
  env?: Record<string, string>;
  initializationOptions?: unknown;
  /** Answer for one `workspace/configuration` item. */
  configuration(section: string | undefined): unknown;
  /** Engine-specific notifications (for example a version notice). */
  onNotification?(method: string, params: unknown): void;
}

export interface Engine {
  readonly id: string;
  /** Finds the binary and settings. Throws an Error with a one-line message if it cannot. */
  prepare(ctx: EngineContext): Promise<EngineSetup>;
}

export interface LanguageProvider {
  /** Short id, used in the registry key and in the `[lsp:<id>]` log prefix. */
  readonly id: string;
  /** Extensions with the dot, lower case. */
  readonly extensions: readonly string[];
  /** Files that mark a project root; used for a file outside every known root. */
  readonly rootMarkers: readonly string[];
  /** Files whose directory is one project (for grouping dependents). */
  readonly projectMarkers: readonly string[];
  readonly ignoredDirs: readonly string[];
  readonly readiness: ReadinessConfig;
  /** LSP languageId for a file path, or undefined if the provider does not claim it. */
  languageIdFor(path: string): string | undefined;
  /**
   * Groups files of one project, for opening one file per project.
   * `isProjectDir` tells whether a relative directory ("" is the root) holds a project marker.
   */
  projectKey(relPath: string, isProjectDir: (relDir: string) => boolean): string;
  /** The engine to start for this provider. */
  engine(): Engine;
}
