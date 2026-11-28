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

/** The only place where runtime-specific APIs are allowed. */
export interface Runtime {
  readonly name: RuntimeName;
  writeStderr(text: string): void;
  getEnv(name: string): string | undefined;
  /** A console whose stdout and stderr both go to stderr. */
  createStderrConsole(): StderrConsole;
  /** Calls `cb` once when stdin ends. */
  onStdinClose(cb: () => void): void;
  /** Calls `cb` on SIGINT or SIGTERM. */
  onSignal(cb: () => void): void;
  exit(code: number): never;
}
