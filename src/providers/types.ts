import type { Logger } from "../logger";
import type { LspDiagnostic, NotChecked } from "../lsp/diagnostics";
import type { DirEntry, Runtime } from "../runtime";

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
  /** Everything on disk in each folder the scan entered, also what git ignores. */
  entries: ReadonlyMap<string, readonly DirEntry[]>;
}

/** `isolated`: the server sees the file only while it is open. */
export type FileScope = "isolated";
export type FileScopeTest = (relPath: string) => FileScope | undefined;

/**
 * What a file in a build folder is: `source`, a file of a project like any other; `output`, written
 * by the compiler from source that is there too; `unknown`, any other.
 */
export type BuildFile = "source" | "output" | "unknown";

/** What a file calls a name that it exports: that name, or `module` for the module itself (a default export). */
export type ExportedAs = { name: string } | "module";

/** How many strings in the text of `file` (an absolute path) can name one module. */
export interface ModuleUses {
  (text: string, file: string): number;
  /** The names that lead to the module without a relative path: `@app/core/inbox`, `#db`. */
  names?: readonly string[];
}

/** One line of a config file (a path relative to the root, a 1-based line). */
export interface ConfigLine {
  path: string;
  line: number;
  text: string;
}

/** Provider-owned readiness numbers; the rule itself lives in `lsp/readiness`. */
export interface ReadinessConfig {
  quietMs: number;
  capMs: number;
}

export interface EngineContext {
  /** Realpath of the workspace root of this server. */
  root: string;
  /** Realpath of the file whose call started this server; a hint for where to look first. */
  startFile?: string;
  runtime: Runtime;
  logger: Logger;
}

/** An open document, and a way to ask the server about it. */
export interface OpenDocument {
  request(method: string, params: unknown): Promise<unknown>;
  path: string;
  uri: string;
}

/** What an engine gets to pull the diagnostics of one open document. */
export type DiagnosticsPullInput = OpenDocument;

/** What `EngineSetup.beforeOpen` gets. */
export interface BeforeOpenInput {
  /**
   * Opens a document that is not on the disk with this text, or shows a file that is with another
   * text; again with a new text changes it. groot never opens the file itself.
   */
  show(path: string, languageId: string, text: string): void;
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
   * Prepares the server for a file, before the file is opened (each time it is synced, so do the
   * work once): the documents that the server needs beside it.
   */
  beforeOpen?(path: string, io: BeforeOpenInput): Promise<void>;
  /**
   * True for an isolated file that the server read with the project of another file since
   * `beforeOpen` of that one: it need not be open to be searched. False when not sure.
   */
  readBeside?(path: string): Promise<boolean>;
  /**
   * The config whose settings the server does not have for an open file with this text, when an
   * import of the file needs them: names that come through it are not found there.
   */
  partlyRead?(doc: OpenDocument, text: string): Promise<string | undefined>;
  /**
   * Runs before the diagnostics of a file are read. A result means the engine cannot check the
   * file in the project it belongs to: the file then gets no diagnostics, only that reason
   * (false errors from a project that leaves the file out would be worse).
   */
  diagnosticsCheck?(input: DiagnosticsPullInput): Promise<NotChecked | undefined>;
  /**
   * Readiness strategy. Missing: progress, else the first push. `pull-diagnostics`:
   * ready when the server answered `textDocument/diagnostic` for every document groot opened
   * (used only when the server has the pull capability). `initialize`: ready once `initialize`
   * returned, for a server that sends neither progress nor diagnostics.
   */
  readiness?: "pull-diagnostics" | "initialize";
  /**
   * True when the server finds implementations in other projects only when asked from a file
   * that uses the symbol. `def` with `kind: implementation` then also asks from the
   * first use in other files (bounded).
   */
  implementationFromUseSites?: boolean;
  /**
   * True when `callHierarchy/incomingCalls` sees only callers in the project of the declaration.
   * `brief` then lists the first reference sites (`uses`) when a reference lies in
   * another project, instead of an incomplete caller list.
   */
  callHierarchyPerProject?: boolean;
  /**
   * True when `workspace/symbol` searches only the projects the server has loaded, so it finds
   * a symbol of a package only after a file of that package is open. `symbols`
   * then opens one file per project first (bounded). Missing: one open file is enough.
   */
  workspaceSymbolPerProject?: boolean;
  /**
   * True when `workspace/symbol` searches only the projects the server has loaded, and the
   * server also loads projects on its own (those a root config references), so groot cannot
   * tell which ones are loaded. `symbols` then opens one file of each project whose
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
   * True for a text edit in a file move's answer that has nothing to do with the move, which
   * the server is known to add (for example a rewrite of a path into another form of the same
   * path). `mv` does not apply it and says how many it left out. It is never asked
   * about edits of the moved file itself. `path` is the absolute real path of the edited file;
   * `oldText` is the text the edit replaces.
   */
  unrelatedMoveEdit?(edit: { path: string; oldText: string; newText: string }): boolean;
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
  /** Display name for `groot status` and logs; the id is shown when missing. */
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

/** A 0-based place in a file, with a UTF-16 column, as in LSP. */
export interface SourcePosition {
  line: number;
  character: number;
}
export interface SourceRange {
  start: SourcePosition;
  end: SourcePosition;
}

/** A place where a statement or a call may start, found by text. */
export interface SourcePlace {
  at: SourcePosition;
  /** The server's ranges around `at`, the smallest first; undefined when it gave none. */
  ranges?: readonly SourceRange[] | undefined;
}

/** A test, a group of tests or a test hook (see `LanguageProvider.outlineTestCalls`). */
export interface OutlineTestCall {
  /** `step`: a part of a test (`test.step`). */
  kind: "test" | "group" | "hook" | "step";
  /** Shown name, printed without a label word: `it("adds an item")`. */
  name: string;
  /** The whole call. */
  range: SourceRange;
  /** Its callee, with a table of cases: symbols in it are no part of the test. */
  callee: SourceRange;
}

/** What a file exports (see `LanguageProvider.outlineExports`). Lines are 0-based. */
export interface OutlineExports {
  /** Statements that export what they declare: every top-level symbol named in one is exported. */
  declared: readonly { range: SourceRange; isDefault: boolean }[];
  /**
   * Names exported by a statement of their own (a list, a default by name, an anonymous default
   * and `export =`, both named as the servers name them), with an alias, the statement's first
   * line, and the entry text to show for a statement that gives no plain name.
   */
  named: readonly {
    name: string;
    alias?: string;
    isDefault?: boolean;
    line: number;
    text?: string;
  }[];
  /** Statements that export from another file: first and last line, the text after `export`. */
  reexports: readonly { line: number; endLine: number; text: string }[];
  /** Statements that declare nothing (a list, a default by name, a re-export). */
  statements: readonly SourceRange[];
  /** Exports of the file that this data leaves out, said where it shows no exports. */
  unread?: string;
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
  /**
   * 1-based line of the first syntax error of the parse, when there is one: the parser's
   * recovery may have dropped or moved the entries near it.
   */
  errorLine?: number;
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

/** A request an extra server may get at a place. */
export type ExtraRequest = "definition" | "hover";

/**
 * A known server asked next to the language's server, for a request at a place in a file the
 * language claims (for example CSS Modules for `styles.card` in a TSX file). It serves no file
 * alone and gets no other request.
 */
export interface ExtraServer {
  /** Short name: the label of its answers and its registry id. */
  readonly name: string;
  /** Display name for `groot status`. */
  readonly label: string;
  /** Extensions of the files it is asked for, with the dot, lower case. */
  readonly extensions: readonly string[];
  /** The binary, looked up in the root's `node_modules/.bin`, then on PATH. */
  readonly command: string;
  readonly args: readonly string[];
  /** How to get it, one command for `groot status`. */
  readonly install: string;
  /** The requests it is asked for; sent only when its capabilities have them too. */
  readonly requests: readonly ExtraRequest[];
  /** True when a file with this text can have an answer of the server. Cheap. Missing: always. */
  wants?(text: string): boolean;
}

export interface LanguageProvider {
  /** Short id, used in the registry key and in the `[lsp:<id>]` log prefix. */
  readonly id: string;
  /** Extensions with the dot, lower case. */
  readonly extensions: readonly string[];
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
  /** Folder names that are always left out. */
  readonly ignoredDirs: readonly string[];
  /**
   * Folder names that mostly hold build output (`dist`). Without git they are left out; in a git
   * work tree `buildFiles` says what each file that git keeps there is. Missing: none.
   */
  readonly buildDirs?: readonly string[];
  /** What the files under `buildDirs` are, by their path relative to the root. Missing: all `unknown`. */
  buildFiles?(
    runtime: Runtime,
    root: string,
    scan: ScanView,
  ): Promise<(relPath: string) => BuildFile>;
  /**
   * Tells how a source text exports the name at a 0-based line and column: empty there when it is no
   * export, and undefined alone when the text exports nothing. Another name and a module lead to
   * uses that do not hold the symbol's own name.
   */
  exportedAs?(text: string): ((line: number, column: number) => readonly ExportedAs[]) | undefined;
  /**
   * Finds the strings that can name the module at `relPath` (relative to the root) in other files.
   * `asDefault`: also what uses its default export through an object that holds the whole module.
   */
  moduleUses?(
    runtime: Runtime,
    root: string,
    scan: ScanView & { candidates: readonly string[] },
    relPath: string,
    asDefault?: boolean,
  ): Promise<ModuleUses>;
  /** The lines of the project and package files that name the source file at `relPath`: no server edits all of them. */
  configLines?(
    runtime: Runtime,
    root: string,
    scan: ScanView,
    relPath: string,
  ): Promise<ConfigLine[]>;
  /**
   * The paths, there or not, that an import of the file at `relPath` can also mean: in TS `a.js`
   * and `a.d.ts` for `a.ts`. The server takes one of them, and at run time it may be another.
   */
  sameModule?(relPath: string): string[];
  /** True when the name after this start of a line declares a type that others can implement. */
  declaresType?(lineStart: string): boolean;
  readonly readiness: ReadinessConfig;
  /** Name shown by `groot status`, for example `TypeScript`. */
  readonly label: string;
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
   * the rest as not searched.
   */
  fileScope?(runtime: Runtime, root: string, scan: ScanView): Promise<FileScopeTest>;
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
   * The head of the interface whose name is on the 1-based `line`: `body`, the place of its body's
   * `{`, and `inherits`, the text between the name and the body (one space for
   * white space) when the interface inherits members (in TS `<T> extends A, B`). Undefined when
   * the body is not found near the name. A server may list the members of a type literal in the
   * head (`extends Base<{ x: T }>`) as the interface's own: they are left out. `hover` says
   * "own" members with the head when it inherits.
   */
  interfaceHead?(
    lines: readonly string[],
    line: number,
    name: string,
  ): { body: SourcePosition; inherits?: string } | undefined;
  /**
   * The signature of a declaration that starts at `lines[0]`: the count of lines (at most
   * `max`) until the round brackets opened on them are closed, outside strings and comments;
   * `open` when they are still open after `max` lines. Without this hook, a signature is one line.
   */
  signatureLines?(lines: readonly string[], max: number): { count: number; open: boolean };
  /**
   * Implementation targets without a name (in TS an object literal that is an argument or a
   * returned value, or a method inside one), not declared implementations: `impl` leaves them
   * out, with a note that counts them by `label` (`object literal`).
   */
  readonly namelessImplementations?: {
    readonly label: string;
    /**
     * True for such a target. `lines` are the source lines of the target file, `index` the
     * 0-based line and `column` the 0-based UTF-16 column of the target's start. `ranges`: the
     * server's ranges around the target, the smallest first, when `needsRanges` asked for them;
     * without them such a target is not called nameless.
     */
    test(
      lines: readonly string[],
      index: number,
      column: number,
      ranges?: readonly SourceRange[],
    ): boolean;
    /** True for a target that `test` can only tell with the ranges around it (a member). */
    needsRanges(lines: readonly string[], index: number, column: number): boolean;
  };
  /**
   * True for an implementation target (as in `namelessImplementations`) that is a value whose type
   * only holds the type `name` (`const all: Tool[] = []`): servers list it, and it is none.
   */
  onlyHoldsType?(lines: readonly string[], index: number, column: number, name: string): boolean;
  /**
   * True when a symbol inside a function body (`parent` is the final label of its direct
   * container) is part of the `outline`; `label` is its own final label. The body's other
   * symbols are left out with everything below them. Without this hook, named inner functions
   * and methods stay.
   */
  outlineLocal?(symbol: OutlineSymbol, label: string): boolean;
  /**
   * The test calls of a file, whatever their callback. `find` gives the 0-based places where one
   * may start, by text only; `read` decides with the server's ranges there. `testFile`: the
   * file is one by `isTestFile`. A test call is an outline entry at any depth, also inside a
   * function body.
   */
  outlineTestCalls?: {
    find(lines: readonly string[]): SourcePosition[];
    read(
      lines: readonly string[],
      places: readonly SourcePlace[],
      testFile: boolean,
    ): OutlineTestCall[];
  };
  /**
   * The call (`beforeEach()`) for a symbol that the server names after a test call that it is the
   * callback of; undefined for any other symbol. Its named inner functions are kept, as in any
   * function, where only the server's symbols are read.
   */
  testCallback?(symbol: OutlineSymbol): string | undefined;
  /**
   * What a file exports (the servers do not say it): `outline` marks the exported top-level
   * symbols and lists re-exports as entries of their own. `find` gives the places where an
   * export statement may start, by text only; `read` decides with the server's ranges there.
   */
  outlineExports?: {
    find(lines: readonly string[]): SourcePosition[];
    read(lines: readonly string[], places: readonly SourcePlace[]): OutlineExports;
  };
  /**
   * True when the 0-based line `index` is part of an import statement. `brief` then
   * shows a later use of the file instead of its import.
   */
  importLine?(lines: readonly string[], index: number): boolean;
  /**
   * True when the name that starts after `before` (the text of its line up to there) only closes
   * an element (`</Card>`): no use of its own.
   */
  closesElement?(before: string): boolean;
  /**
   * True when `between`, the text between the two names of a rename edit, makes the first a key and
   * the second its value or its variable (`a: b`), not an alias (`a as b`).
   */
  isKeyed?(between: string): boolean;
  /**
   * The relative module paths in the strings of a source text of `file` (an absolute path), as
   * 0-based ranges, each with the absolute paths it can lead to, best first. No disk is asked:
   * the first target that exists is the one. `mv` finds the paths that the server does not update.
   */
  relativePaths?(text: string, file: string): { start: number; end: number; targets: string[] }[];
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
