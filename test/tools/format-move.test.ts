import { describe, expect, test } from "bun:test";
import { formatMove } from "../../src/tools/format/move-file";
import { expectGolden } from "./golden";

const at = (line: number, column: number) => ({ line, column });
const base = {
  root: "/w",
  from: "/w/src/util/math.ts",
  to: "/w/src/lib/sum.ts",
  mentionText: "math",
};

describe("move formatter", () => {
  test("applied, with a mention", () => {
    expectGolden(
      "fmt-move-applied",
      formatMove({
        ...base,
        files: [
          { path: "/w/src/app.ts", positions: [at(1, 22)] },
          { path: "/w/src/deep/x.ts", positions: [at(1, 22)] },
          { path: "/w/src/index.ts", positions: [at(1, 16)] },
        ],
        applied: true,
        mentions: {
          lines: [{ path: "/w/src/app.ts", line: 2, text: "// see util/math for add" }],
          walkCapped: false,
        },
      }),
    );
  });

  test("dry run lists the same files and the moved file's own edits", () => {
    expectGolden(
      "fmt-move-dry",
      formatMove({
        ...base,
        files: [
          { path: "/w/src/app.ts", positions: [at(1, 22), at(4, 9)] },
          { path: "/w/src/util/math.ts", positions: [at(1, 20)] },
        ],
        applied: false,
        notes: ["(note)"],
      }),
    );
  });

  test("no import to update: 0 edits, files with no edit are not listed", () => {
    expect(
      formatMove({
        ...base,
        files: [{ path: "/w/src/util/math.ts", positions: [] }],
        applied: true,
        mentions: { lines: [], walkCapped: false },
      }),
    ).toBe("Moved src/util/math.ts → src/lib/sum.ts: 0 edits (applied)");
  });

  test("caps on files and mentions", () => {
    const files = Array.from({ length: 32 }, (_, i) => ({
      path: `/w/src/f${String(i).padStart(2, "0")}.ts`,
      positions: Array.from({ length: i === 0 ? 10 : 1 }, (_, j) => at(j + 1, 3)),
    }));
    const lines = Array.from({ length: 12 }, (_, i) => ({
      path: `/w/docs/d${i}.ts`,
      line: 1,
      text: `// util/math ${"x".repeat(i === 0 ? 120 : 1)}`,
    }));
    expectGolden(
      "fmt-move-caps",
      formatMove({ ...base, files, applied: true, mentions: { lines, walkCapped: true } }),
    );
  });
});
