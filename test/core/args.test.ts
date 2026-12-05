import { describe, expect, test } from "bun:test";
import { type ArgSpec, positionArgs, validateArgs } from "../../src/core/args";

const args: ArgSpec[] = [
  { name: "file", type: "string", required: true },
  { name: "limit", type: "number", default: 30, min: 1, max: 100 },
  { name: "all", type: "boolean" },
  { name: "names", type: "string[]" },
  { name: "mode", type: "string", enum: ["a", "b"] },
];

describe("validateArgs", () => {
  test("fills defaults", () => {
    expect(validateArgs(args, { file: "a.ts" })).toEqual({
      ok: true,
      value: { file: "a.ts", limit: 30 },
    });
  });

  test("missing required argument", () => {
    expect(validateArgs(args, {})).toEqual({
      ok: false,
      error: 'bad argument "file": expected string',
    });
    expect(validateArgs(args, undefined)).toMatchObject({ ok: false });
  });

  test("wrong types", () => {
    const e = (v: object) => (validateArgs(args, { file: "a", ...v }) as { error: string }).error;
    expect(e({ limit: "5" })).toBe('bad argument "limit": expected number');
    expect(e({ all: "yes" })).toBe('bad argument "all": expected boolean');
    expect(e({ names: [1] })).toBe('bad argument "names": expected string[]');
    expect(e({ limit: Number.NaN })).toBe('bad argument "limit": expected number');
    const ints: ArgSpec[] = [{ name: "offset", type: "integer" }];
    expect(validateArgs(ints, { offset: 1.5 })).toEqual({
      ok: false,
      error: 'bad argument "offset": expected integer',
    });
    expect(validateArgs(ints, { offset: 2 })).toEqual({ ok: true, value: { offset: 2 } });
  });

  test("range and enum", () => {
    const e = (v: object) => (validateArgs(args, { file: "a", ...v }) as { error: string }).error;
    expect(e({ limit: 0 })).toContain("from 1 to 100");
    expect(e({ limit: 101 })).toContain("from 1 to 100");
    expect(e({ mode: "c" })).toContain("one of a, b");
  });

  test("an argument with a flag is named by the flag", () => {
    const flagged: readonly ArgSpec[] = [
      { name: "depth", flag: "depth", type: "integer", min: 1, max: 6 },
    ];
    expect(validateArgs(flagged, { depth: 9 })).toEqual({
      ok: false,
      error: "--depth: must be from 1 to 6",
    });
    expect(validateArgs(flagged, { depth: 0 })).toMatchObject({
      error: "--depth: must be from 1 to 6",
    });
    expect(validateArgs(flagged, { depth: "x" })).toEqual({
      ok: false,
      error: "--depth: expected integer",
    });
  });

  test("unknown argument and non-object input", () => {
    expect(validateArgs(args, { file: "a", nope: 1 })).toEqual({
      ok: false,
      error: 'unknown argument "nope"',
    });
    expect(validateArgs(args, [])).toMatchObject({ ok: false });
    expect(validateArgs(args, "x")).toMatchObject({ ok: false });
  });

  test("a valid full input passes", () => {
    const r = validateArgs(args, { file: "a", limit: 5, all: true, names: ["x"], mode: "b" });
    expect(r).toEqual({
      ok: true,
      value: { file: "a", limit: 5, all: true, names: ["x"], mode: "b" },
    });
  });
});

describe("positionArgs", () => {
  test("file and line are required; there is no occurrence", () => {
    expect(positionArgs.map((a) => a.name)).toEqual(["file", "line", "symbol", "column"]);
    expect(positionArgs.filter((a) => a.required).map((a) => a.name)).toEqual(["file", "line"]);
    expect(validateArgs(positionArgs, { file: "a.ts", line: 3, occurrence: 2 })).toEqual({
      ok: false,
      error: 'unknown argument "occurrence"',
    });
  });

  test("validation", () => {
    expect(validateArgs(positionArgs, { file: "a.ts", line: 3, symbol: "x" }).ok).toBe(true);
    const bad = validateArgs(positionArgs, { file: "a.ts", line: 0, symbol: "x" });
    expect(bad).toEqual({ ok: false, error: 'bad argument "line": must be at least 1' });
  });
});

describe("array length limits", () => {
  const files: ArgSpec[] = [{ name: "files", type: "string[]", required: true, min: 1, max: 2 }];
  test("validation counts items", () => {
    expect(validateArgs(files, { files: [] })).toEqual({
      ok: false,
      error: 'bad argument "files": needs at least 1 item(s)',
    });
    expect(validateArgs(files, { files: ["a", "b", "c"] })).toEqual({
      ok: false,
      error: 'bad argument "files": at most 2 items',
    });
    expect(validateArgs(files, { files: ["a"] })).toMatchObject({ ok: true });
  });
});
