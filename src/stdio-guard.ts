import type { StderrConsole, StdoutConsoleMethod } from "./runtime";

const STDOUT_METHODS: readonly StdoutConsoleMethod[] = [
  "log",
  "info",
  "debug",
  "dir",
  "dirxml",
  "table",
  "group",
  "groupCollapsed",
  "groupEnd",
  "count",
  "countReset",
  "time",
  "timeLog",
  "timeEnd",
];

/**
 * Stdout belongs to MCP JSON-RPC. Rebinds console methods that print to stdout
 * to `stderrConsole`, which writes to stderr (from the runtime adapter).
 */
export function redirectConsoleToStderr(
  stderrConsole: StderrConsole,
  target: StderrConsole = console,
): void {
  for (const m of STDOUT_METHODS) target[m] = stderrConsole[m].bind(stderrConsole) as never;
}
