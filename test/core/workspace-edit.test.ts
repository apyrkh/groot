import { describe, expect, test } from "bun:test";
import {
  applyEdits,
  eolOf,
  locateEdits,
  parseWorkspaceEdit,
  type TextEdit,
} from "../../src/core/workspace-edit";

const rules = {
  root: "/w",
  protectedDirs: ["node_modules", ".git"],
  fromFileUri: (u: string) => u.replace("file://", ""),
  realpath: async (p: string) => p,
};
const edit = (l: number, a: number, b: number, newText = "X"): TextEdit => ({
  range: { start: { line: l, character: a }, end: { line: l, character: b } },
  newText,
});

describe("parseWorkspaceEdit", () => {
  test("groups changes and documentChanges per file, sorted, deduplicated", async () => {
    const r = await parseWorkspaceEdit(
      {
        changes: { "file:///w/b.ts": [edit(0, 0, 1), edit(0, 0, 1)] },
        documentChanges: [
          {
            textDocument: { uri: "file:///w/a.ts", version: 1 },
            edits: [edit(2, 0, 1), edit(0, 0, 1)],
          },
        ],
      },
      rules,
    );
    expect(r.ok && r.files.map((f) => [f.path, f.edits.length])).toEqual([
      ["/w/a.ts", 2],
      ["/w/b.ts", 1],
    ]);
    expect(r.ok && r.files[0]?.edits[0]?.range.start.line).toBe(0);
  });

  test("resource operations are refused", async () => {
    for (const dc of [
      { kind: "create", uri: "file:///w/n.ts" },
      { kind: "rename", oldUri: "file:///w/a.ts", newUri: "file:///w/b.ts" },
      { kind: "delete", uri: "file:///w/a.ts" },
    ]) {
      const r = await parseWorkspaceEdit({ documentChanges: [dc] }, rules);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toContain("file operation");
    }
  });

  test("outside the root and protected directories are refused", async () => {
    for (const uri of [
      "file:///other/a.ts",
      "file:///w/node_modules/p/a.ts",
      "file:///w/x/.git/a.ts",
      "file:///wx/a.ts",
    ]) {
      const r = await parseWorkspaceEdit({ changes: { [uri]: [edit(0, 0, 1)] } }, rules);
      expect(r.ok).toBe(false);
    }
  });

  test("a symlink is resolved before the root check", async () => {
    const r = await parseWorkspaceEdit(
      { changes: { "file:///w/link.ts": [edit(0, 0, 1)] } },
      { ...rules, realpath: async () => "/elsewhere/a.ts" },
    );
    expect(r.ok).toBe(false);
  });

  test("overlapping edits are refused", async () => {
    const r = await parseWorkspaceEdit(
      { changes: { "file:///w/a.ts": [edit(0, 0, 5), edit(0, 3, 6)] } },
      rules,
    );
    expect(!r.ok && r.error).toContain("overlapping");
  });
});

describe("applying edits", () => {
  const run = (text: string, edits: TextEdit[]) => {
    const l = locateEdits(text, edits);
    return l && applyEdits(text, l);
  };

  test("edits apply from the end, on LF, CRLF and CR", () => {
    for (const eol of ["\n", "\r\n", "\r"]) {
      const text = `aa bb${eol}cc bb${eol}`;
      expect(run(text, [edit(0, 3, 5, "Z"), edit(1, 3, 5, "Y")])).toBe(`aa Z${eol}cc Y${eol}`);
    }
  });

  test("UTF-16 columns count a surrogate pair as two", () => {
    expect(run("𝒳 bb", [edit(0, 3, 5, "Z")])).toBe("𝒳 Z");
  });

  test("a new text with a line break follows the file's line ending", () => {
    expect(run("a\r\nb\r\n", [edit(0, 0, 1, "x\ny")])).toBe("x\r\ny\r\nb\r\n");
    expect(eolOf("no break")).toBe("\n");
  });

  test("a range outside the text is refused", () => {
    expect(run("one\n", [edit(5, 0, 1)])).toBeUndefined();
  });

  test("a position past the line end is clamped", () => {
    expect(run("ab\ncd", [edit(0, 1, 99, "Z")])).toBe("aZ\ncd");
  });
});
