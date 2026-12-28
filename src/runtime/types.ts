export type RuntimeName = "bun" | "node";

/** Console methods that print to stdout. */
export type StdoutConsoleMethod =
  | "log"
  | "info"
  | "debug"
  | "dir"
  | "dirxml"
  | "table"
  | "group"
  | "groupCollapsed"
  | "groupEnd"
  | "count"
  | "countReset"
  | "time"
  | "timeLog"
  | "timeEnd";

export type StderrConsole = Pick<Console, StdoutConsoleMethod>;

export interface SpawnOptions {
  cwd?: string;
  /** Added to the parent environment. */
  env?: Record<string, string>;
}

export interface SpawnedProcess {
  readonly pid: number | undefined;
  /** Writes one buffer; resolves when the pipe accepted it (waits for drain). */
  write(bytes: Uint8Array): Promise<void>;
  onStdout(cb: (chunk: Uint8Array) => void): void;
  /** Stderr is always read, even when nobody listens. */
  onStderr(cb: (chunk: Uint8Array) => void): void;
  /** Called once, after the process ended (or failed to start, with code null). */
  onExit(cb: (code: number | null, signal: string | null) => void): void;
  kill(signal?: "SIGTERM" | "SIGKILL" | "SIGINT"): void;
}

export interface DirEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface FileStat {
  mtimeMs: number;
  size: number;
  isDirectory: boolean;
  isFile: boolean;
  /** Permission bits (`st_mode & 0o7777`). */
  mode: number;
  /** Number of hard links. */
  nlink: number;
}

/** The only place where runtime-specific APIs are allowed. */
export interface Runtime {
  readonly name: RuntimeName;
  /** Version of the running runtime (`24.11.0`, `1.4.4`). */
  readonly version: string;
  writeStderr(text: string): void;
  /** Shell front end only (server mode keeps stdout for JSON-RPC). Resolves once flushed. */
  writeStdout(text: string): Promise<void>;
  /** Command-line arguments after the script path. */
  readonly argv: readonly string[];
  getEnv(name: string): string | undefined;
  /** A console whose stdout and stderr both go to stderr. */
  createStderrConsole(): StderrConsole;
  exit(code: number): never;
  /**
   * From now on SIGHUP, SIGINT and SIGTERM do not end the process: each one calls `cb` with the
   * exit code that a shell gives for it (128 plus its number). Calling the result stops that.
   */
  onSignal(cb: (exitCode: number) => void): () => void;

  spawn(cmd: string, args: string[], opts?: SpawnOptions): SpawnedProcess;
  /** Reads a text file: UTF-16 with a byte order mark (kept in the text), else UTF-8. */
  readFile(path: string): Promise<string>;
  /** Returns null when the path does not exist. */
  stat(path: string): Promise<FileStat | null>;
  /** Writes UTF-8 text; with `mode` the permission bits are set exactly (umask ignored). */
  writeFile(path: string, text: string, mode?: number): Promise<void>;
  /** Creates a file with this text; false, and nothing changed, when the path exists. */
  createFile(path: string, text: string): Promise<boolean>;
  /** Moves a file over another one in the same directory tree (atomic on one file system). */
  rename(from: string, to: string): Promise<void>;
  /** Deletes a file; a missing file is not an error. */
  remove(path: string): Promise<void>;
  /** Creates a folder and its missing parents; returns the folders it created, outermost first. */
  mkdir(path: string): Promise<string[]>;
  /** Removes an empty folder; fails when it is not empty. A missing folder is not an error. */
  rmdir(path: string): Promise<void>;
  readdir(path: string): Promise<DirEntry[]>;
  realpath(path: string): Promise<string>;
  /**
   * The files git does not ignore under `root`, as paths relative to it: tracked files and
   * untracked files that no ignore rule hides (`git ls-files --cached --others
   * --exclude-standard`). A folder that is a nested repository or a submodule is one entry,
   * `name` or `name/`. Undefined when `root` is not in a git work tree, git is missing or fails,
   * or the answer is empty.
   */
  gitFileList(root: string): Promise<string[] | undefined>;
  exists(path: string): Promise<boolean>;
  /** False when the path is there but this user may not read it; true also when it is gone. */
  isReadable(path: string): Promise<boolean>;
  /** Finds an executable on PATH (or on the given PATH string). */
  which(bin: string, pathEnv?: string): Promise<string | undefined>;
  cwd(): string;
  /** Path of the running runtime binary (node or bun), to start a JS file with it. */
  readonly execPath: string;
  /** OS and CPU names as Node gives them (`darwin`, `linux`; `arm64`, `x64`). */
  readonly platform: string;
  readonly arch: string;
  /** Id of this process, sent to language servers so they can exit with us. */
  readonly pid: number;
  /** True when a process with this id runs, also one of another user. */
  isAlive(pid: number): boolean;
  /** Always escapes "@" as "%40", whatever the runtime does. */
  toFileUri(path: string): string;
  fromFileUri(uri: string): string;
  /**
   * RSS in bytes of each asked pid and all its descendants, from one `ps` call. A pid that is
   * not found is missing from the map; on Windows or on error the map is empty.
   */
  processTreeRss(pids: readonly number[]): Promise<Map<number, number>>;
  /** Physical memory of the machine in bytes. */
  readonly totalMemoryBytes: number;
  /** Directory of an installed dependency of groot, or undefined. */
  resolvePackageDir(name: string): string | undefined;
  /** A file shipped in groot's own package (`grammars/x.wasm`, a path from its root), or undefined. */
  packageFile(rel: string): string | undefined;
  /**
   * Starts a worker thread for `fnSource`, the source of a self-contained function of one
   * argument (no imports, no outer names, structured-clone input and output). Unlike the main
   * thread, it can be stopped while it runs, also inside a regular expression.
   */
  startWorker(fnSource: string): PureWorker;
}

/** A worker thread that runs one pure function; see `Runtime.startWorker`. */
export interface PureWorker {
  /**
   * The function's result for `input`, or `timeout` when it took more than `timeoutMs` (the
   * worker is then stopped). Rejects when the function throws. One call at a time.
   */
  run(input: unknown, timeoutMs: number): Promise<{ value: unknown } | "timeout">;
  /** Stops the worker. */
  close(): void;
}
