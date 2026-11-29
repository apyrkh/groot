import { describe, expect, test } from "bun:test";
import { parsePs, treeRss } from "../src/runtime/ps";

const TEXT = `  100     1  2000
  101   100  1000
  102   101   500
  200     1   300
this line is bad
  300   100  x
`;

describe("parsePs", () => {
  test("parses rows and skips bad lines", () => {
    const rows = parsePs(TEXT);
    expect(rows.map((r) => r.pid)).toEqual([100, 101, 102, 200]);
    expect(rows[1]).toEqual({ pid: 101, ppid: 100, rssKiB: 1000 });
  });

  test("keeps the command when it is there", () => {
    const rows = parsePs("  7   1  64 /usr/bin/node --flag a b\n");
    expect(rows).toEqual([{ pid: 7, ppid: 1, rssKiB: 64, command: "/usr/bin/node --flag a b" }]);
  });
});

describe("treeRss", () => {
  const rows = parsePs(TEXT);
  test("sums the pid and all descendants, in bytes", () => {
    expect(treeRss(rows, 100)).toBe(3500 * 1024);
    expect(treeRss(rows, 101)).toBe(1500 * 1024);
    expect(treeRss(rows, 200)).toBe(300 * 1024);
  });
  test("a missing pid gives undefined", () => {
    expect(treeRss(rows, 999)).toBeUndefined();
  });
});
