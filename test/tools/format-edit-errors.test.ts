import { describe, expect, test } from "bun:test";
import { newItems } from "../../src/tools/edit-check";
import type { DiagItem } from "../../src/tools/format/diagnostics";
import { editErrorLines, type FileDiag } from "../../src/tools/format/edit-errors";
import { expectGolden } from "./golden";

const item = (level: 1 | 2, line: number, code: string, message: string): DiagItem => ({
  level,
  line,
  column: 3,
  code,
  message,
});
const at = (path: string, i: DiagItem): FileDiag => ({ path, item: i });

describe("edit errors formatter", () => {
  test("none, one file and many files", () => {
    expectGolden(
      "fmt-edit-errors-none",
      [
        ...editErrorLines({ state: "checked", files: 1, items: [] }, "new"),
        ...editErrorLines({ state: "checked", files: 3, items: [] }, "new"),
        ...editErrorLines({ state: "checked", files: 2, items: [] }, "left"),
      ].join("\n"),
    );
  });

  test("errors before warnings, then path and line, capped", () => {
    const items = [
      at("src/b.ts", item(2, 1, "TS6133", "'x' is declared but its value is never read.")),
      at("src/b.ts", item(1, 9, "TS2304", "Cannot find name 'add'.")),
      at("src/a.ts", item(1, 4, "TS2305", `Module '"./lib/sum"' has no exported member 'add'.`)),
      at(
        "src/a.ts",
        item(1, 2, "TS2307", "Cannot find module './math' or its corresponding type declarations."),
      ),
      at("src/c.ts", item(1, 7, "TS2304", "Cannot find name 'add'.")),
      at("src/c.ts", item(1, 8, "TS2304", "Cannot find name 'add'.")),
      at("src/c.ts", item(1, 9, "TS2304", "Cannot find name 'add'.")),
    ];
    expectGolden(
      "fmt-edit-errors-new",
      editErrorLines({ state: "checked", files: 3, items }, "new").join("\n"),
    );
  });

  test("not checked", () => {
    expectGolden(
      "fmt-edit-errors-skipped",
      [
        ...editErrorLines({ state: "skipped", reason: "the checker took longer than 4 s" }, "new"),
        ...editErrorLines({ state: "skipped", reason: "the checker was still updating" }, "left"),
      ].join("\n"),
    );
  });
});

describe("new errors", () => {
  test("by code and message, not line; counts repeats", () => {
    const old = [item(1, 5, "TS2322", "a"), item(1, 9, "TS2304", "b")];
    const now = [
      item(1, 7, "TS2322", "a"),
      item(1, 11, "TS2304", "b"),
      item(1, 12, "TS2304", "b"),
      item(1, 1, "TS2307", "c"),
    ];
    expect(newItems(old, now).map((i) => `${i.line} ${i.code}`)).toEqual(["12 TS2304", "1 TS2307"]);
  });
});
