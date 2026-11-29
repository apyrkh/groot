import { describe, test } from "bun:test";
import { formatRename } from "../../src/tools/format/rename";
import { expectGolden } from "./golden";

const pos = (n: number) => Array.from({ length: n }, (_, i) => ({ line: i + 1, column: 3 }));
const files = (n: number, per = 1) =>
  Array.from({ length: n }, (_, i) => ({
    path: `/w/src/f${String(i).padStart(2, "0")}.ts`,
    positions: pos(per),
  }));

describe("rename formatter", () => {
  test("applied, one edit", () => {
    expectGolden(
      "fmt-rename-one",
      formatRename({ root: "/w", oldName: "a", newName: "b", files: files(1), applied: true }),
    );
  });
  test("dry run with notes", () => {
    expectGolden(
      "fmt-rename-dry",
      formatRename({
        root: "/w",
        oldName: "a",
        newName: "b",
        files: files(2, 2),
        applied: false,
        notes: ["(resolved at line 4)"],
      }),
    );
  });
  test("caps on files and positions say what is left", () => {
    expectGolden(
      "fmt-rename-caps",
      formatRename({
        root: "/w",
        oldName: "a",
        newName: "b",
        files: [...files(1, 11), ...files(32).slice(1)],
        applied: true,
      }),
    );
  });
  test("edits that keep the old name are listed", () => {
    expectGolden(
      "fmt-rename-kept",
      formatRename({
        root: "/w",
        oldName: "a",
        newName: "b",
        files: [
          { path: "/w/src/barrel.ts", positions: pos(1), kept: pos(1) },
          { path: "/w/src/obj.ts", positions: pos(2), kept: [{ line: 2, column: 3 }] },
        ],
        applied: true,
      }),
    );
  });
});
