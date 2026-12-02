// The campaign budget: a ledger of spent $ per campaign that survives restarts, and the next
// run's cap. The cap math is pure; the ledger is one JSON line per finished run.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/** About one large request: Claude Code checks its budget between requests, so a run can pass
 *  its own cap by at most one request. */
export const MARGIN_USD = 0.3;

export interface LedgerEntry {
  id: string;
  task: string;
  arm: string;
  repeat: number;
  costUsd: number;
  status: string;
  version: string;
  at: string;
}

export function parseLedger(text: string): LedgerEntry[] {
  return text
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as LedgerEntry);
}

export const spentUsd = (entries: LedgerEntry[]): number =>
  entries.reduce((n, e) => n + (Number.isFinite(e.costUsd) ? e.costUsd : 0), 0);

/**
 * The `--max-budget-usd` for the next run: `min(perRunCap, cap - spent - margin)`, or null when
 * nothing is left (the campaign stops).
 */
export function nextRunCap(
  capUsd: number,
  spent: number,
  perRunCapUsd: number,
  margin = MARGIN_USD,
): number | null {
  const left = capUsd - spent - margin;
  // Round first: 1.15 * 100 is 114.99999999999999 in binary floating point.
  const cap = Math.floor(Math.round(Math.min(perRunCapUsd, left) * 1e4) / 100) / 100;
  return cap > 0 ? cap : null;
}

export function readLedger(path: string): LedgerEntry[] {
  return existsSync(path) ? parseLedger(readFileSync(path, "utf8")) : [];
}

export function appendLedger(path: string, e: LedgerEntry): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(e)}\n`);
}
