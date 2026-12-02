import type { Logger } from "../logger";

export const DEFAULT_MAX_SERVERS = 8;
/** The default memory budget is this share of the machine's memory. */
const DEFAULT_MEMORY_SHARE = 4;
const MB = 1024 * 1024;

/** The server budget of one groot process. `0` turns a limit off. */
export interface ServerLimits {
  maxServers: number;
  memoryBudgetBytes: number;
}

/** A whole number >= 0, or undefined (with a warning) for anything else. Unset is undefined. */
function parseLimit(name: string, value: string | undefined, logger: Logger): number | undefined {
  const v = value?.trim();
  if (v === undefined || v === "") return undefined;
  if (/^\d+$/.test(v)) return Number(v);
  logger.warn(`${name}=${value} is not a whole number >= 0; using the default`);
  return undefined;
}

/** Reads `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB`; defaults 8 and a quarter of the memory. */
export function parseServerLimits(
  env: { maxServers: string | undefined; memoryMb: string | undefined },
  totalMemoryBytes: number,
  logger: Logger,
): ServerLimits {
  const maxServers = parseLimit("GROOT_MAX_SERVERS", env.maxServers, logger);
  const memoryMb = parseLimit("GROOT_MEMORY_MB", env.memoryMb, logger);
  return {
    maxServers: maxServers ?? DEFAULT_MAX_SERVERS,
    memoryBudgetBytes:
      memoryMb !== undefined ? memoryMb * MB : Math.floor(totalMemoryBytes / DEFAULT_MEMORY_SHARE),
  };
}
