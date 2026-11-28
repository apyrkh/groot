import type { Runtime } from "./runtime";

export type LogLevel = "error" | "info" | "debug";

const RANK: Record<LogLevel, number> = { error: 0, info: 1, debug: 2 };

export function parseLogLevel(value: string | undefined): LogLevel {
  const v = value?.trim().toLowerCase();
  return v === "error" || v === "info" || v === "debug" ? v : "info";
}

export interface Logger {
  error(message: string): void;
  info(message: string): void;
  debug(message: string): void;
}

export function createLogger(runtime: Runtime, level: LogLevel): Logger {
  const write = (at: LogLevel, message: string) => {
    if (RANK[at] <= RANK[level]) runtime.writeStderr(`[groot-mcp] ${at}: ${message}\n`);
  };
  return {
    error: (m) => write("error", m),
    info: (m) => write("info", m),
    debug: (m) => write("debug", m),
  };
}
