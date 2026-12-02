import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendLedger,
  type LedgerEntry,
  nextRunCap,
  readLedger,
  spentUsd,
} from "../../bench/ab/budget";

const entry = (id: string, costUsd: number): LedgerEntry => ({
  id,
  task: "hono-callers",
  arm: "plain",
  repeat: 1,
  costUsd,
  status: "pass",
  version: "2.1.334",
  at: "2026-12-02T00:00:00.000Z",
});

describe("nextRunCap", () => {
  test("cap reached: $4.75 spent of $5 with a $0.30 margin starts no run", () => {
    expect(nextRunCap(5, 4.75, 1.5, 0.3)).toBeNull();
  });
  test("the per-run cap, or what is left when that is smaller", () => {
    expect(nextRunCap(5, 0, 1.5)).toBe(1.5);
    expect(nextRunCap(5, 3.9, 1.5)).toBe(0.8);
    expect(nextRunCap(5, 4.695, 1.5)).toBeNull();
  });
  test("no cent lost to binary floating point", () => {
    expect(nextRunCap(5, 0, 1.15)).toBe(1.15);
    expect(nextRunCap(5, 4.41, 1.5)).toBe(0.29);
  });
});

describe("ledger", () => {
  const dir = mkdtempSync(join(tmpdir(), "groot-ab-ledger-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("a restart reads the existing ledger and goes on from its total", () => {
    const path = join(dir, "pilot/ledger.jsonl");
    expect(readLedger(path)).toEqual([]);
    appendLedger(path, entry("a", 1.25));
    appendLedger(path, entry("b", 2));
    // A new process: only the file is shared.
    const again = readLedger(path);
    expect(again.map((e) => e.id)).toEqual(["a", "b"]);
    expect(spentUsd(again)).toBe(3.25);
    expect(nextRunCap(5, spentUsd(again), 1.5)).toBe(1.45);
  });
});
