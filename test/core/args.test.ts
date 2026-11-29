import { describe, expect, test } from "bun:test";
import { type ArgSpec, positionArgs, toJsonSchema, validateArgs } from "../../src/core/args";

const args: ArgSpec[] = [
  { name: "file", type: "string", required: true, description: "File path" },
  { name: "limit", type: "number", default: 30, min: 1, max: 100, description: "Max items" },
  { name: "all", type: "boolean", description: "Everything" },
  { name: "names", type: "string[]", description: "Names" },
  { name: "mode", type: "string", enum: ["a", "b"], description: "Mode" },
];

describe("toJsonSchema", () => {
  test("types, required, defaults and limits", () => {
    expect(toJsonSchema(args)).toEqual({
      type: "object",
      properties: {
        file: { type: "string", description: "File path" },
        limit: { type: "number", description: "Max items", default: 30, minimum: 1, maximum: 100 },
        all: { type: "boolean", description: "Everything" },
        names: { type: "array", items: { type: "string" }, description: "Names" },
        mode: { type: "string", description: "Mode", enum: ["a", "b"] },
      },
      required: ["file"],
      additionalProperties: false,
    });
  });

  test("no required key when nothing is required", () => {
    expect(toJsonSchema([args[1] as ArgSpec])).not.toHaveProperty("required");
  });
});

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
    const ints: ArgSpec[] = [{ name: "offset", type: "integer", description: "o" }];
    expect(validateArgs(ints, { offset: 1.5 })).toEqual({
      ok: false,
      error: 'bad argument "offset": expected integer',
    });
    expect(validateArgs(ints, { offset: 2 })).toEqual({ ok: true, value: { offset: 2 } });
    expect(toJsonSchema(ints).properties.offset?.type).toBe("integer");
  });

  test("range and enum", () => {
    const e = (v: object) => (validateArgs(args, { file: "a", ...v }) as { error: string }).error;
    expect(e({ limit: 0 })).toContain("at least 1");
    expect(e({ limit: 101 })).toContain("at most 100");
    expect(e({ mode: "c" })).toContain("one of a, b");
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
  test("schema requires file and line only", () => {
    const schema = toJsonSchema(positionArgs);
    expect(schema.required).toEqual(["file", "line"]);
    expect(Object.keys(schema.properties)).toEqual([
      "file",
      "line",
      "symbol",
      "column",
      "occurrence",
    ]);
  });

  test("validation", () => {
    expect(validateArgs(positionArgs, { file: "a.ts", line: 3, symbol: "x" }).ok).toBe(true);
    const bad = validateArgs(positionArgs, { file: "a.ts", line: 0, symbol: "x" });
    expect(bad).toEqual({ ok: false, error: 'bad argument "line": must be at least 1' });
  });
});

describe("array length limits", () => {
  const files: ArgSpec[] = [
    { name: "files", type: "string[]", required: true, min: 1, max: 2, description: "f" },
  ];
  test("schema uses minItems and maxItems", () => {
    expect(toJsonSchema(files).properties.files).toMatchObject({ minItems: 1, maxItems: 2 });
  });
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
