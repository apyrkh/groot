import { describe, expect, test } from "bun:test";
import { parseServerLimits } from "../../src/core/budget";
import type { Logger } from "../../src/logger";

const MB = 1024 * 1024;
const GB = 1024 * MB;

function logger() {
  const warnings: string[] = [];
  const log: Logger = {
    error: () => {},
    warn: (m) => warnings.push(m),
    info: () => {},
    debug: () => {},
  };
  return { log, warnings };
}

const parse = (maxServers: string | undefined, memoryMb: string | undefined, total = 16 * GB) => {
  const l = logger();
  return { ...parseServerLimits({ maxServers, memoryMb }, total, l.log), warnings: l.warnings };
};

describe("parseServerLimits", () => {
  test("unset: 8 servers and a quarter of the memory", () => {
    expect(parse(undefined, undefined)).toEqual({
      maxServers: 8,
      memoryBudgetBytes: 4 * GB,
      warnings: [],
    });
    expect(parse("", " ", 18 * GB).memoryBudgetBytes).toBe(4.5 * GB);
  });

  test("0 turns a limit off", () => {
    expect(parse("0", "0")).toEqual({ maxServers: 0, memoryBudgetBytes: 0, warnings: [] });
  });

  test("a whole number is used", () => {
    expect(parse("3", "2048")).toEqual({
      maxServers: 3,
      memoryBudgetBytes: 2048 * MB,
      warnings: [],
    });
  });

  test("an invalid value warns and uses the default", () => {
    for (const bad of ["lots", "-1", "1.5"]) {
      const r = parse(bad, bad);
      expect(r.maxServers).toBe(8);
      expect(r.memoryBudgetBytes).toBe(4 * GB);
      expect(r.warnings).toHaveLength(2);
      expect(r.warnings[1]).toContain(`GROOT_MEMORY_MB=${bad}`);
    }
  });
});
