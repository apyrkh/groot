import { describe, expect, test } from "bun:test";
import {
  candidateOf,
  classifySession,
  type Ev,
  isTestFile,
  type ReadRow,
  sameFile,
  searchHits,
  sedSpans,
  shellEditTargets,
  shellReadTargets,
  traceLines,
} from "../../spikes/s17-read-classify";

describe("shellReadTargets", () => {
  test("whole, range and several files", () => {
    expect(shellReadTargets("cat src/a.ts")).toEqual([{ file: "src/a.ts", shape: "whole" }]);
    expect(shellReadTargets("sed -n '10,40p' src/a.ts")).toEqual([
      { file: "src/a.ts", shape: "range", from: 10, to: 40, len: 31 },
    ]);
    expect(shellReadTargets("head -n 50 a.ts")[0]).toMatchObject({
      shape: "range",
      from: 1,
      to: 50,
    });
    const multi = shellReadTargets("cat a.ts b.ts; sed -n 1,20p c.ts");
    expect(multi.map((t) => [t.file, t.shape, t.multi])).toEqual([
      ["a.ts", "whole", true],
      ["b.ts", "whole", true],
      ["c.ts", "range", true],
    ]);
  });

  test("a pipe narrows or filters the read", () => {
    expect(shellReadTargets("cat a.ts | head -30")[0]).toMatchObject({ shape: "range", to: 30 });
    expect(shellReadTargets("cat a.ts | rg foo")[0]?.shape).toBe("filtered");
    expect(shellReadTargets("cat README.md")).toEqual([]);
  });

  test("sed spans", () => {
    expect(sedSpans("5p")).toEqual([{ from: 5, to: 5 }]);
    expect(sedSpans("10,+5p;30,40p")).toEqual([
      { from: 10, to: 15 },
      { from: 30, to: 40 },
    ]);
    expect(sedSpans("/foo/,/bar/p")).toBeNull();
  });
});

describe("edits, hits and traces", () => {
  test("shell edits", () => {
    expect(shellEditTargets("sed -i '' 's/a/b/' src/x.ts")).toEqual(["src/x.ts"]);
    expect(shellEditTargets("cat > src/y.ts <<'EOF'\nx\nEOF")).toEqual(["src/y.ts"]);
    expect(shellEditTargets("cat src/x.ts")).toEqual([]);
  });

  test("search hits with and without a file name", () => {
    const h = searchHits("src/a.ts:12:foo\nsrc/a.ts:30-bar\nother.ts:4:x");
    expect(h.get("src/a.ts")).toEqual([12, 30]);
    expect(searchHits("7:foo", "src/b.ts").get("src/b.ts")).toEqual([7]);
  });

  test("trace lines need an error word", () => {
    expect(traceLines("error at src/a.ts:12:3").get("src/a.ts")).toEqual([12]);
    expect(traceLines("ok src/a.ts:12").size).toBe(0);
  });

  test("paths and test files", () => {
    expect(sameFile("/r/src/a.ts", "/x/r/src/a.ts")).toBe(true);
    expect(sameFile("/r/src/a.ts", "/r/lib/a.ts")).toBe(false);
    expect(isTestFile("/r/src/a.spec.ts")).toBe(true);
    expect(isTestFile("/r/src/a.ts")).toBe(false);
  });
});

const ev = (p: Partial<Ev>): Ev => ({
  kind: "other",
  agent: "x",
  ts: 0,
  reads: [],
  edits: [],
  hits: new Map(),
  symbolSearch: false,
  trace: new Map(),
  chars: 400,
  outLines: 10,
  maxLineNo: 0,
  inWindow: true,
  tool: "shell",
  ...p,
});

describe("classifySession", () => {
  test("a read around a search hit, then an edit of the same file", () => {
    const evs = [
      ev({ kind: "search", ts: 1, hits: new Map([["/r/a.ts", [20]]]) }),
      ev({
        kind: "read",
        ts: 2,
        reads: [{ file: "a.ts", key: "/r/a.ts", shape: "range", from: 10, to: 40, len: 31 }],
      }),
      ev({ kind: "edit", ts: 3, edits: ["/r/a.ts"] }),
    ];
    const [row] = classifySession([evs], () => 500);
    expect(row).toMatchObject({
      before: "search-hit",
      aroundHit: true,
      after: "edit-same",
      candidate: "e-none",
      tokens: 100,
    });
  });

  test("candidate rules", () => {
    const base: Omit<ReadRow, "candidate"> = {
      call: 0,
      tool: "shell",
      shape: "whole",
      multi: false,
      test: false,
      tokens: 1000,
      fileLines: 400,
      before: "none",
      aroundHit: false,
      symbolLead: false,
      after: "read-other",
      editLater: false,
      repeatInSession: false,
      rereadAfterOwnEdit: false,
    };
    expect(candidateOf(base)).toBe("b-outline-range");
    expect(candidateOf({ ...base, fileLines: 80 })).toBe("e-none");
    expect(candidateOf({ ...base, before: "search-hit", symbolLead: true })).toBe("a-def");
    expect(candidateOf({ ...base, shape: "range", before: "trace", aroundHit: true })).toBe(
      "c-at-line",
    );
    expect(candidateOf({ ...base, multi: true, symbolLead: true })).toBe("d-multi-def");
    expect(candidateOf({ ...base, shape: "range" })).toBe("e-none");
  });
});
