import type { BesideRule } from "../core/ignored";
import type { Logger } from "../logger";
import type { LspDiagnostic } from "../lsp/diagnostics";
import type { Runtime } from "../runtime";

/** Entry names of one directory, from the tree scan. */
export interface DirListing {
  files: readonly string[];
  dirs: readonly string[];
}

/** What the tree scan of the dependents step found, for `LanguageProvider.fileScope`. */
export interface ScanView {
  /** Relative directories ("" is the root) that hold a project marker. */
  projectDirs: ReadonlySet<string>;
  /** Entry names of each project directory. */
  listings: ReadonlyMap<string, DirListing>;
}

/** `isolated`: the server sees the file only while it is open. */
export type FileScope = "isolated";
export type FileScopeTest = (relPath: string) => FileScope | undefined;

/** Provider-owned readiness numbers; the rule itself lives in `lsp/readiness`. */
export interface ReadinessConfig {
  quietMs: number;
  capMs: number;
  /**
   * With a ready signal (`EngineSetup.readySignal`): time after the start when a missing signal
   * counts as a stuck import. Calls then stop waiting and get a "may be incomplete" note.
   */
  importCeilingMs?: number;
}

export interface EngineContext {
  /** Realpath of the workspace root of this server. */
  root: string;
  /** Realpath of the file whose call started this server; a hint for where to look first. */
  startFile?: string;
  runtime: Runtime;
  logger: Logger;
}

/** What an engine gets to pull the diagnostics of one open document. */
export interface DiagnosticsPullInput {
  request(method: string, params: unknown): Promise<unknown>;
  /** Sends a notification to the server (for example disk edits it may not have seen). */
  notify(method: string, params: unknown): void;
  path: string;
  uri: string;
  /** True when groot has this path open and synced (so the server got its text from us). */
  isOpen(path: string): boolean;
}

/** A file move that `EngineSetup.checkFileMove` may refuse. */
export interface FileMoveInput {
  from: string;
  to: string;
  pathKind(path: string): Promise<"file" | "dir" | undefined>;
}

/** Everything the lifecycle code needs to start one server. */
export interface EngineSetup {
  command: string;
  args: string[];
  env?: Record<string, string>;
  initializationOptions?: unknown;
  /** Answer for one `workspace/configuration` item. */
  configuration(section: string | undefined): unknown;
  /**
   * Diagnostics of an open document for the state the server has now, for engines whose
   * push diagnostics cannot say "done" (no version, no message for a clean file).
   */
  pullDiagnostics?(input: DiagnosticsPullInput): Promise<LspDiagnostic[]>;
  /**
   * True when a `pullDiagnostics` answer may still change soon: the server may not know yet
   * of a recent disk edit to a file groot does not have open (it learns of those through its
   * own file watcher). The handle then pulls again until two answers match. Missing: always
   * for `pullDiagnostics`, never for standard pull diagnostics. With standard pull it runs
   * before the pull, so the engine may first tell the server of such edits (`input.notify`).
   */
  diagnosticsMayLag?(input: DiagnosticsPullInput): Promise<boolean>;
  /** Wait between those pulls when the server's file watcher is slower than the default. */
  diagnosticsSettleMs?: number;
  /** Per-request timeout for a server that is slower than the default (`HandleTimeouts.requestMs`). */
  requestMs?: number;
  /**
   * True for the title of a progress that belongs to one request (for example "Finding
   * references"), not to loading. Readiness then ignores that progress, so a request does not
   * make the next call wait for a quiet period.
   */
  ignoreProgress?(title: string | undefined): boolean;
  /** Short detail for `groot_status` (for example the TypeScript version and source). */
  statusDetail?: string;
  /**
   * Readiness strategy. Missing: the A5 rule (progress, else first push). `pull-diagnostics`:
   * ready when the server answered `textDocument/diagnostic` for every document groot opened
   * (used only when the server has the pull capability).
   */
  readiness?: "pull-diagnostics";
  /**
   * Ready-signal strategy: the server is ready once a notification `method` passes `test`
   * (for example the end of a build import), and stays ready until a restart. Wins over
   * `readiness`. A call that hits the cap before the signal gets the importing answer and sends
   * nothing to the server.
   */
  readySignal?: { method: string; test(params: unknown): boolean };
  /**
   * True when the server finds implementations in other projects only when asked from a file
   * that uses the symbol. `lsp_definition` with `kind: implementation` then also asks from the
   * first use in other files (bounded).
   */
  implementationFromUseSites?: boolean;
  /**
   * True when `callHierarchy/incomingCalls` sees only callers in the project of the declaration.
   * `symbol_brief` then lists the first reference sites (`uses`) when a reference lies in
   * another project, instead of an incomplete caller list.
   */
  callHierarchyPerProject?: boolean;
  /**
   * True when `workspace/symbol` searches only the projects the server has loaded, so it finds
   * a symbol of a package only after a file of that package is open. `lsp_workspace_symbol`
   * then opens one file per project first (bounded). Missing: one open file is enough.
   */
  workspaceSymbolPerProject?: boolean;
  /**
   * True when `workspace/symbol` searches only the projects the server has loaded, and the
   * server also loads projects on its own (those a root config references), so groot cannot
   * tell which ones are loaded. `lsp_workspace_symbol` then opens one file of each project whose
   * files hold the query (any case) first, the only projects that can hold its exact name
   * (bounded, as `workspaceSymbolPerProject`); such a project left unloaded cuts the search.
   */
  workspaceSymbolQueryProjects?: boolean;
  /**
   * Answers a workspace-wide symbol search itself, as `SymbolInformation[]`, for a server whose
   * own `workspace/symbol` covers fewer projects than it has loaded. `request` talks to the
   * server. When it throws, the standard `workspace/symbol` is used.
   */
  workspaceSymbols?(
    query: string,
    request: (method: string, params: unknown) => Promise<unknown>,
  ): Promise<unknown[]>;
  /**
   * The most matches `workspaceSymbols` (or the server's own search) returns, when it cuts its
   * answer. The answer is ranked, exact names first, so one that ends on an exact name may have
   * dropped more of them.
   */
  workspaceSymbolCap?: number;
  /**
   * Runs once per tool call before the call opens its file and waits: for example tell a server
   * that has no file watcher of its own about disk changes (`input.notify`). Overlapping calls
   * share one run. A number result is the file cap the step hit (the root has more files than
   * that to scan): the answer then says file changes are not tracked.
   */
  beforeCall?(input: Pick<DiagnosticsPullInput, "notify" | "isOpen">): Promise<number | undefined>;
  /**
   * True to declare `documentChanges` and the resource operations; `lsp_rename` then applies a
   * file rename the server adds to its edit (for example a class rename that renames its file).
   */
  fileRenames?: boolean;
  /**
   * Refuses a file move the server is known to get wrong: a one-line reason, or undefined to go
   * on. Paths are absolute and real. Used by `lsp_move_file` before it asks the server.
   */
  checkFileMove?(input: FileMoveInput): Promise<string | undefined>;
  /**
   * True for a text edit in a file move's answer that has nothing to do with the move, which
   * the server is known to add (for example a rewrite of a path into another form of the same
   * path). `lsp_move_file` does not apply it and says how many it left out. It is never asked
   * about edits of the moved file itself. `path` is the absolute real path of the edited file;
   * `oldText` is the text the edit replaces.
   */
  unrelatedMoveEdit?(edit: { path: string; oldText: string; newText: string }): boolean;
  /**
   * Short label and text of a definition target that is not a `file:` URI (for example a
   * library class), or undefined when the engine cannot read it. `request` talks to the server.
   */
  externalSource?(
    uri: string,
    request: (method: string, params: unknown) => Promise<unknown>,
  ): Promise<{ label: string; text: string } | undefined>;
  /**
   * Rewrites a hover text before it is shown (for example a link to an absolute file path).
   * Used by `lsp_hover` and `symbol_brief`.
   */
  cleanHover?(text: string): string;
  /**
   * Engine-specific notifications (for example a version notice), and
   * `textDocument/publishDiagnostics` for files groot did not open (for example a project
   * config). A returned one-line reason means this engine cannot serve the root: a running
   * server then switches to the next engine of its list.
   */
  onNotification?(method: string, params: unknown): string | undefined;
  /**
   * Runs right after `initialize` when another engine is left: a one-line reason refuses this
   * root, and the next engine starts instead (the fallback warning names the reason).
   */
  checkStart?(io: StartCheckInput): Promise<string | undefined>;
}

/** What `EngineSetup.checkStart` gets: the new server and the file whose call starts it. */
export interface StartCheckInput {
  request(method: string, params: unknown): Promise<unknown>;
  notify(method: string, params: unknown): void;
  /**
   * Aborted when the start goes on (the check is done or ran out of time): undo what the check
   * opened at once, so a late close does not hit a document groot opens next.
   */
  signal: AbortSignal;
  /** Realpath of the start file, when there is one. */
  startFile?: string;
}

/**
 * Where an engine's server binary is for a root, found without starting it (`Engine.locate`):
 * what `groot status` shows.
 */
export type EngineLocation =
  | {
      found: true;
      /** Where it came from: `project`, `PATH`, `bundled` or `env` (an override variable). */
      source: string;
      /** The file that starts (the script, when it runs under groot's own runtime). */
      path: string;
      /** Version and more, for example `TS 7.0.2`; missing when it is not cheap to know. */
      detail?: string;
    }
  | {
      found: false;
      /** The places looked at, in order. */
      checked: string[];
      /** One line: how to get it. */
      install?: string;
    };

export interface Engine {
  readonly id: string;
  /** Display name for `groot_status`; the id is shown when missing. */
  readonly name?: string;
  /** Finds the binary like `prepare` does, but starts nothing and never throws. */
  locate?(ctx: EngineContext): Promise<EngineLocation>;
  /** Finds the binary and settings. Throws an Error with a one-line message if it cannot. */
  prepare(ctx: EngineContext): Promise<EngineSetup>;
}

/** One symbol of an `outline`, as the provider's `outlineLabel` sees it. */
export interface OutlineSymbol {
  /** LSP SymbolKind. */
  kind: number;
  name: string;
  /**
   * Source text of the line of the name (`lines[index]`); on a very long line (minified,
   * bundled) only a part of it around the name.
   */
  line: string;
  /**
   * All source lines and the 0-based index of the name's line, for statements split over lines;
   * a very long line is cut to its start.
   */
  lines: readonly string[];
  index: number;
  /** Final label of the enclosing symbol; undefined at the top level. */
  parent?: string | undefined;
}

/**
 * Rank of a workspace symbol match, for ordering a list of matches: 1 an exported top-level
 * declaration outside tests, 2 any other declaration outside tests, 3 a match in a test file.
 */
export type SymbolTier = 1 | 2 | 3;

/** One workspace symbol match, as `LanguageProvider.symbolTier` sees it. */
export interface SymbolTierInput {
  /** Path relative to the server root, with `/`. */
  relPath: string;
  /** True when the server gave a container (a member, or a name inside a function). */
  inContainer: boolean;
  /** Source text of the line of the name; empty when the server gave no line. */
  lineText: string;
}

/** Name and official page of a language server, for the server instructions. */
export interface EngineLink {
  name: string;
  /** One stable official URL (the repository). */
  url: string;
}

/** One place of a file's structure, from groot's own parse (see `StructureProvider`). */
export interface StructureNode {
  /** The whole entry as shown (`.btn`, `@media (min-width: 640px)`, `main#app`, `scripts`). */
  name: string;
  /** 1-based line where the entry starts. */
  line: number;
  /** 1-based first and last line of the entry's whole range. */
  startLine: number;
  endLine: number;
  /**
   * 0-based UTF-16 column where the entry starts on `startLine`, and where it ends on `endLine`
   * (exclusive): a grep hit on a line with several entries goes to the one around the match.
   */
  startColumn: number;
  endColumn: number;
  children: StructureNode[];
}

/** The structure of one file. */
export interface StructureOutline {
  /** The outline, nested. */
  nodes: StructureNode[];
  /**
   * The places for `at` and `grep`, when they differ from `nodes` (for example a flat list of
   * JSON keys named by their whole path). Missing: `nodes`.
   */
  places?: StructureNode[];
}

/**
 * A language groot reads only the structure of: its own parser, no language server. Its files
 * get `outline`, `at` and `grep` context; every other command says it is not available.
 */
export interface StructureProvider {
  readonly id: string;
  /** Display name, for example `CSS`. */
  readonly label: string;
  /** Extensions with the dot, lower case. */
  readonly extensions: readonly string[];
  /** Where its grammar is, for `groot status`. Loads nothing and never throws. */
  locate(runtime: Runtime): EngineLocation & { name: string };
  /** The structure of a file's text. Loads the parser on first use. */
  outline(text: string, runtime: Runtime): Promise<StructureOutline>;
}

export interface LanguageProvider {
  /** Short id, used in the registry key and in the `[lsp:<id>]` log prefix. */
  readonly id: string;
  /** Extensions with the dot, lower case. */
  readonly extensions: readonly string[];
  /**
   * Frozen (D9): its files are still served, but its extensions are not named in the list of
   * supported extensions.
   */
  readonly frozen?: boolean;
  /**
   * Extensions (with the dot, lower case) of files that can use this language's code (an
   * import, a component tag) but that no server of groot reads, for example `.vue` for
   * TypeScript. Answers about a name or a path count its text mentions there as "not checked".
   */
  readonly textOnlyExtensions?: readonly string[];
  /** Files that mark a project root; used for a file outside every known root. */
  readonly rootMarkers: readonly string[];
  /** Files whose directory is one project (for grouping dependents). */
  readonly projectMarkers: readonly string[];
  readonly ignoredDirs: readonly string[];
  /** Folders ignored only next to a build file (see `BesideRule`), on top of `ignoredDirs`. */
  readonly ignoredBesideBuildFile?: BesideRule;
  readonly readiness: ReadinessConfig;
  /** Name shown in the instructions, for example `Java`. */
  readonly label: string;
  /** The servers that may serve this language, with their official links. */
  readonly engineLinks: readonly EngineLink[];
  /** Settings from the environment that change the engine choice, as `NAME=value`, for `groot status`. */
  readonly envSettings?: readonly string[];
  /** LSP languageId for a file path, or undefined if the provider does not claim it. */
  languageIdFor(path: string): string | undefined;
  /**
   * Groups files of one project, for opening one file per project.
   * `isProjectDir` tells whether a relative directory ("" is the root) holds a project marker.
   */
  projectKey(relPath: string, isProjectDir: (relDir: string) => boolean): string;
  /**
   * Which single files the server sees only while they are open (for example a test file that
   * no project config owns), built once per step from the tree scan. The test gets a relative
   * path and answers `isolated`, or undefined for a file of its project group. An isolated file
   * is a group of its own, so the step opens every one that uses the name (bounded) and names
   * the rest as not searched. `engineId` is the id of the engine that serves the root, when the
   * rules differ between engines.
   */
  fileScope?(
    runtime: Runtime,
    root: string,
    scan: ScanView,
    engineId?: string,
  ): Promise<FileScopeTest>;
  /**
   * True for a file that a project config often leaves out (a tool config, a declaration
   * file). Opening it may load no project, so the workspace warm-up opens it only when its
   * project has no other file.
   */
  auxiliaryFile?(relPath: string): boolean;
  /**
   * Why `name` is not a legal new name for the symbol now called `oldName`, or undefined. Servers
   * often accept any text, so a bad name would be written to disk.
   */
  validateNewName?(name: string, oldName: string): string | undefined;
  /**
   * Label of one `outline` symbol, from its LSP kind and the source line of its name. Servers
   * differ on what a type alias, a function-valued constant or an enum member is. Returns the
   * label (`type`, `function`), `null` to leave the symbol out (for example an import binding),
   * or undefined to use the label of the LSP kind.
   */
  outlineLabel?(symbol: OutlineSymbol): string | null | undefined;
  /**
   * Implementation targets without a name (in TS an object literal that is an argument or a
   * returned value), not declared implementations: `impl` leaves them out, with a note that
   * counts them by `label` (`object literal`).
   */
  readonly namelessImplementations?: {
    readonly label: string;
    /**
     * True for such a target. `lines` are the source lines of the target file, `index` the
     * 0-based line and `column` the 0-based UTF-16 column of the target's start.
     */
    test(lines: readonly string[], index: number, column: number): boolean;
  };
  /**
   * True when a symbol inside a function body (`parent` is the final label of its direct
   * container) is part of the `outline`; `label` is its own final label. The body's other
   * symbols are left out with everything below them. Without this hook, named inner functions
   * and methods stay.
   */
  outlineLocal?(symbol: OutlineSymbol, label: string): boolean;
  /**
   * True when the 0-based line `index` is part of an import statement. `symbol_brief` then
   * shows a later use of the file instead of its import.
   */
  importLine?(lines: readonly string[], index: number): boolean;
  /**
   * The characters that can be part of a name, as the body of a regex character class (for
   * example `\w$`). Used to find a name in a file as a whole word. Missing: letters, digits and `_`.
   */
  readonly identifierChars?: string;
  /** Rank of a workspace symbol match, used only to order a list of matches. Missing: tier 2. */
  symbolTier?(entry: SymbolTierInput): SymbolTier;
  /**
   * True for a test file, by its path relative to the root (`/` separators). The text search of
   * the shell leaves such files out unless asked. Missing: no file is a test file.
   */
  isTestFile?(relPath: string): boolean;
  /**
   * The engines to try for this root, in order: the first that starts serves the root, the
   * rest are fallbacks. Must not be empty.
   */
  engines(ctx: EngineContext): Promise<Engine[]>;
  /**
   * The engines for a separate diagnostics server of this root, when the engine that serves
   * the root (`servingEngineId`) must not answer diagnostics there; undefined when it does.
   */
  diagnosticsEngines?(ctx: EngineContext, servingEngineId: string): Promise<Engine[] | undefined>;
}
