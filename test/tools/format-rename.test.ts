import { describe, expect, test } from "bun:test";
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
  test("a file rename adds a file line after the list, before the notes", () => {
    expect(
      formatRename({
        root: "/w",
        oldName: "Base",
        newName: "Root",
        files: [
          { path: "/w/src/app/Base.java", positions: pos(1), moveTo: "/w/src/app/Root.java" },
          { path: "/w/src/app/Use.java", positions: pos(2) },
        ],
        applied: true,
        notes: ["(note)"],
      }),
    ).toBe(
      "Renamed Base → Root: 3 edits in 2 files (applied)\nsrc/app/Base.java: 1:3\nsrc/app/Use.java: 1:3, 2:3\nfile src/app/Base.java → src/app/Root.java\n(note)",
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

  describe("text mentions not renamed", () => {
    const m = (path: string, line: number, text: string) => ({ path: `/w/${path}`, line, text });
    const base = { root: "/w", oldName: "Ctx", newName: "Context", files: files(1), applied: true };
    test("no mention prints nothing", () => {
      expect(
        formatRename({ ...base, mentions: { lines: [], walkCapped: false }, notes: ["(n)"] }),
      ).toBe("Renamed Ctx → Context: 1 edit in 1 file (applied)\nsrc/f00.ts: 1:3\n(n)");
    });
    test("few lines come after the kept line and before the notes", () => {
      expectGolden(
        "fmt-rename-mentions",
        formatRename({
          ...base,
          files: [{ path: "/w/src/f00.ts", positions: pos(1), kept: pos(1) }],
          mentions: {
            lines: [
              m("src/f00.ts", 7, "  // Ctx is made per request  "),
              m("test/ctx.test.ts", 4, "\tit('Ctx keeps the env', () => {"),
            ],
            walkCapped: false,
          },
          notes: ["(note)"],
        }),
      );
    });
    test("over the cap: 10 lines shown in the given order, the rest counted", () => {
      const lines = [
        m("src/f00.ts", 3, "ctx.Ctx()"),
        ...Array.from({ length: 24 }, (_, i) =>
          m(`test/t${Math.floor(i / 5)}.ts`, (i % 5) * 10 + 1, `runner.Ctx(${i})`),
        ),
      ];
      expectGolden(
        "fmt-rename-mentions-cap",
        formatRename({ ...base, applied: false, mentions: { lines, walkCapped: true } }),
      );
    });
    test("a long line is cut at 100 characters", () => {
      const out = formatRename({
        ...base,
        mentions: { lines: [m("a.ts", 1, `  ${"x".repeat(120)}`)], walkCapped: false },
      });
      expect(out.split("\n").at(-1)).toBe(`a.ts:1: ${"x".repeat(100)}…`);
    });
    test("a long line with the name past the cut shows a window around the name", () => {
      const text = `${"a".repeat(130)} Ctx ${"b".repeat(100)}`;
      const out = formatRename({
        ...base,
        mentions: { lines: [m("a.ts", 1, text)], walkCapped: false },
      });
      expect(out.split("\n").at(-1)).toBe(`a.ts:1: …${"a".repeat(19)} Ctx ${"b".repeat(76)}…`);
    });
  });
});
