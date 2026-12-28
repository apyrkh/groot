import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  classify,
  escapeRe,
  followsNotes,
  nextStep,
  parseReferences,
  parseRename,
  parseUnsearched,
  renameFiles,
  rgFiles,
} from "../../bench/completeness";
import { unsearchedNotes } from "../../src/core/notes";
import { root } from "../helpers";

interface Recorded {
  id: number;
  groot: { output: string }[];
}
const recorded = (
  JSON.parse(readFileSync(join(root, "bench/results/tokens-mcp.json"), "utf8")) as {
    results: Recorded[];
  }
).results;
const outputs = (id: number) => {
  const r = recorded.find((x) => x.id === id);
  if (!r) throw new Error(`task ${id} not recorded`);
  return r.groot.map((s) => s.output);
};
const golden = (name: string) =>
  readFileSync(join(root, "test/tools/golden", `${name}.txt`), "utf8");

describe("not searched notes", () => {
  test("search as text (golden of refs)", () => {
    const u = parseUnsearched(golden("refs-septests-unsearched"));
    expect(u.files).toEqual(
      ["097", "098", "099", "100", "101"].map((n) => `test/sub/m${n}.test.ts`),
    );
    expect(u.more).toBe(0);
    expect(u.way).toEqual({ kind: "text" });
  });

  // The recorded outputs have ways on that groot no longer prints.
  test("repeat 1 call (recorded outputs)", () => {
    const u = parseUnsearched(
      "not searched: t/a.test.ts — 1 mention\n(repeat the command to load them, 1 more call; or search these files as text)",
    );
    expect(u.files).toEqual(["t/a.test.ts"]);
    expect(u.way).toEqual({ kind: "repeat", calls: 1 });
  });

  test("+N more not searched, repeat 2 calls", () => {
    const files = Array.from({ length: 5 }, (_, i) => `not searched: t/m${i}.test.ts — 2 mentions`);
    const u = parseUnsearched(
      `${files.join("\n")}\n(+9 more not searched; repeat the command to load them, 2 more calls; or search these files as text)`,
    );
    expect(u.files).toHaveLength(5);
    expect(u.more).toBe(9);
    expect(u.way).toEqual({ kind: "repeat", calls: 2 });
  });

  test("search as text", () => {
    const u = parseUnsearched(unsearchedNotes([{ path: "t/a.test.ts", mentions: 1 }]).join("\n"));
    expect(u.files).toEqual(["t/a.test.ts"]);
    expect(u.way).toEqual({ kind: "text" });
  });

  test("no note, and other notes, give no way", () => {
    expect(parseUnsearched("x: 1 ref in 1 file\n(resolved at line 4)").way).toBeUndefined();
  });

  test("a note line with no way-on line fails", () => {
    expect(() => parseUnsearched("not searched: a.ts — 1 mention")).toThrow();
  });
});

describe("answer parsers on recorded outputs", () => {
  test("task 3: snippet form", () => {
    const a = parseReferences(outputs(3));
    expect([...a.files]).toEqual([
      ["packages/app-a/src/index.ts", 2],
      ["packages/app-b/src/index.test.ts", 2],
      ["packages/app-b/src/index.ts", 2],
    ]);
    expect(a.unsearched.way).toBeUndefined();
  });

  test("task 8: compact form with enclosing names, one page of 100", () => {
    expect(outputs(8)).toHaveLength(1);
    const a = parseReferences(outputs(8));
    expect(a.files.size).toBe(21);
    expect(a.files.get("src/utils/mount.ts")).toBe(5);
    expect([...a.files.values()].reduce((n, k) => n + k, 0)).toBe(69);
  });

  test("task 21: compact form, 2 pages, a file split over both", () => {
    const a = parseReferences(outputs(21));
    expect(outputs(21)).toHaveLength(2);
    expect(a.files.size).toBe(22);
    expect(a.files.get("tests/test_context.py")).toBe(10);
    expect(a.files.get("src/click/core.py")).toBe(77);
  });

  test("task 5: rename", () => {
    const a = parseRename(outputs(5)[0] as string);
    expect([...a.files]).toEqual([
      ["packages/app-a/src/index.ts", 2],
      ["packages/app-b/src/index.test.ts", 2],
      ["packages/app-b/src/index.ts", 2],
      ["packages/core/src/index.ts", 1],
    ]);
  });

  test("a rename dry run with capped positions and a note", () => {
    const text = [
      "Would rename a → b: 11 edits in 2 files (dry run, nothing written)",
      "src/f00.ts: 1:3, 2:3, 3:3, 4:3, 5:3, 6:3, 7:3, 8:3 +2 more",
      "src/f01.ts: 1:3",
      "not searched: t/x.test.ts — 2 mentions",
      "(repeat the command to load them, 1 more call; or search these files as text)",
    ].join("\n");
    const a = parseRename(text);
    expect(a.files.get("src/f00.ts")).toBe(10);
    expect(a.unsearched.files).toEqual(["t/x.test.ts"]);
  });

  test("no references", () => {
    expect(parseReferences(["no references found for x at 1:1"]).files.size).toBe(0);
  });

  test("a header that does not match the lines fails", () => {
    const [first] = outputs(3);
    expect(() =>
      parseReferences([(first as string).replace("6 refs in 3", "7 refs in 3")]),
    ).toThrow();
    expect(() =>
      parseReferences([(first as string).replace("in 3 files", "in 4 files")]),
    ).toThrow();
    // A missing page.
    expect(() => parseReferences(outputs(21).slice(0, 1))).toThrow();
    expect(() => parseRename((outputs(5)[0] as string).replace("7 edits", "8 edits"))).toThrow();
  });

  test("a rename with unlisted files cannot be checked", () => {
    const text = [
      "Renamed a → b: 3 edits in 3 files (applied)",
      "src/f00.ts: 1:3",
      "+2 more files (2 edits) not listed",
    ].join("\n");
    expect(() => parseRename(text)).toThrow("does not list");
  });
});

describe("classify", () => {
  const oracle = [
    "src/a.ts",
    "src/comment.ts",
    "src/other.ts",
    "test/missed.test.ts",
    "test/named.test.ts",
  ];
  const base = {
    oracle,
    found: new Set(["src/a.ts", "src/alias.ts"]),
    named: new Set(["test/named.test.ts"]),
  };

  test("comment hit, same-name symbol, known miss and groot-only file", () => {
    const c = classify({
      ...base,
      notes: {
        "src/comment.ts": { kind: "not-a-ref", why: "comment" },
        "src/other.ts": { kind: "not-a-ref", why: "other symbol `x.name`" },
        "test/missed.test.ts": { kind: "known-miss", why: "test project not loaded" },
      },
      baseline: new Set(["src/a.ts", "src/other.ts"]),
    });
    expect(c.oracle).toBe(5);
    expect(c.found).toEqual(["src/a.ts"]);
    expect(c.named).toEqual(["test/named.test.ts"]);
    expect(c.explained).toEqual(["src/comment.ts", "src/other.ts"]);
    expect(c.knownMiss).toEqual(["test/missed.test.ts"]);
    expect(c.unexplained).toEqual([]);
    expect(c.grootOnly).toEqual(["src/alias.ts"]);
    expect(c.stale).toEqual([]);
    expect(c.baseline).toEqual({
      misses: ["test/missed.test.ts", "test/named.test.ts"],
      falseHits: ["src/other.ts"],
    });
  });

  test("a file with no note is unexplained", () => {
    const c = classify({ ...base, notes: {} });
    expect(c.unexplained).toEqual(["src/comment.ts", "src/other.ts", "test/missed.test.ts"]);
  });

  test("a known miss that groot now finds is stale", () => {
    const c = classify({
      ...base,
      found: new Set([...base.found, "test/missed.test.ts"]),
      notes: { "test/missed.test.ts": { kind: "known-miss", why: "not loaded" } },
    });
    expect(c.stale).toEqual(["test/missed.test.ts"]);
    expect(c.found).toContain("test/missed.test.ts");
  });

  test("a not-a-ref note for a file rg no longer finds is stale", () => {
    const c = classify({
      ...base,
      notes: { "src/gone.ts": { kind: "not-a-ref", why: "comment" } },
    });
    expect(c.stale).toEqual(["src/gone.ts"]);
  });

  test("a note with no reason or an unknown kind fails", () => {
    expect(() =>
      classify({ ...base, notes: { "src/comment.ts": { kind: "not-a-ref", why: " " } } }),
    ).toThrow("no reason");
    expect(() =>
      classify({
        ...base,
        notes: { "src/comment.ts": { kind: "maybe" as "not-a-ref", why: "x" } },
      }),
    ).toThrow("unknown kind");
  });
});

test("rgFiles reads paths from rg -n output", () => {
  const out = "./shop/a.py:1:x\n./shop/a.py:3:x\nsrc/b.ts:10:y";
  expect([...rgFiles(out)]).toEqual(["shop/a.py", "src/b.ts"]);
});

describe("nextStep", () => {
  const u = (way: Parameters<typeof nextStep>[0]["way"], files: string[] = [], more = 0) => ({
    files,
    more,
    way,
  });
  test("stops with no way-on line", () => {
    expect(nextStep(u(undefined), undefined)).toEqual({ do: "stop" });
  });
  test("repeats up to the named number of calls, then stops", () => {
    const n = u({ kind: "repeat", calls: 2 });
    expect(nextStep(n, undefined)).toEqual({ do: "repeat", left: 1 });
    expect(nextStep(n, 1)).toEqual({ do: "repeat", left: 0 });
    expect(nextStep(n, 0)).toEqual({ do: "stop" });
  });
  test("runs rg over the named files", () => {
    expect(nextStep(u({ kind: "text" }, ["a.ts", "b.ts"]), undefined)).toEqual({
      do: "rg",
      paths: ["a.ts", "b.ts"],
      wide: false,
    });
  });
  test("runs rg over the workspace when some files are not named", () => {
    expect(nextStep(u({ kind: "text" }, ["a.ts"], 3), undefined)).toEqual({
      do: "rg",
      paths: ["."],
      wide: true,
    });
  });
});

describe("enclosing names", () => {
  test("compact runs: names and ' · ' between runs", () => {
    const text = [
      "x: 7 refs in 2 files",
      "src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39 · Context.invoke 530:65",
      "src/utils/url.ts  mergePath 193:11 194:2",
      "snippets=true for source lines",
    ].join("\n");
    const a = parseReferences([text]);
    expect([...a.files]).toEqual([
      ["src/hono-base.ts", 5],
      ["src/utils/url.ts", 2],
    ]);
  });

  test("snippets with the in <name>: prefix", () => {
    const text = "x: 2 refs in 1 file\nsrc/a.ts\n  3:10  import { x }\n  12:9  in main: x()";
    expect([...parseReferences([text]).files]).toEqual([["src/a.ts", 2]]);
  });

  test("a count that does not match the header still fails", () => {
    expect(() => parseReferences(["x: 3 refs in 1 file\nsrc/a.ts  1:1 · run 2:2"])).toThrow();
  });
});

describe("review fixes", () => {
  test("applied rename does not follow notes; dry run and references do", () => {
    expect(followsNotes("rename", {})).toBe(false);
    expect(followsNotes("rename", { dryRun: false })).toBe(false);
    expect(followsNotes("rename", { dryRun: true })).toBe(true);
    expect(followsNotes("refs", {})).toBe(true);
  });

  test("paths that start with ( are kept (references, both forms)", () => {
    const compact = "2 refs in 2 files\n(app)/page.ts  1:1\nsrc/a.ts  3:4";
    expect([...parseReferences([compact]).files.keys()]).toEqual(["(app)/page.ts", "src/a.ts"]);
    const snip = "1 ref in 1 file\n(app)/page.ts\n  4:2  foo()\n(+0 more)";
    expect([...parseReferences([snip]).files.keys()]).toEqual(["(app)/page.ts"]);
  });

  test("a path that starts with ( is kept in a rename answer", () => {
    const text =
      "Would rename a → b: 2 edits in 1 file (dry run, nothing written)\n(app)/page.ts: 1:1, 2:2";
    expect([...parseRename(text).files.keys()]).toEqual(["(app)/page.ts"]);
  });

  test("escapeRe matches names with regex characters as text", () => {
    expect(escapeRe("$el")).toBe("\\$el");
    expect(escapeRe("a.b(c)")).toBe("a\\.b\\(c\\)");
    expect(escapeRe("computeTotal")).toBe("computeTotal");
    expect(new RegExp(escapeRe("a+b")).test("a+b")).toBe(true);
  });

  test("renameFiles: empty rg output lists no files", () => {
    expect(renameFiles("")).toEqual([]);
    expect(renameFiles("a.ts:1:x\na.ts:2:y\n./b.ts:3:z")).toEqual(["a.ts", "./b.ts"]);
  });
});
