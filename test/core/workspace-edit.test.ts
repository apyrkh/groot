import { describe, expect, test } from "bun:test";
import { ignoredSegment } from "../../src/core/ignored";
import {
  applyEdits,
  eolOf,
  locateEdits,
  parseWorkspaceEdit,
  splitWideEdits,
  type TextEdit,
} from "../../src/core/workspace-edit";

const rules = {
  root: "/w",
  leftOut: (p: string) => ignoredSegment("/w", p, ["node_modules", ".git"]),
  fromFileUri: (u: string) => u.replace("file://", ""),
  realpath: async (p: string) => p,
};
const edit = (l: number, a: number, b: number, newText = "X"): TextEdit => ({
  range: { start: { line: l, character: a }, end: { line: l, character: b } },
  newText,
});

describe("parseWorkspaceEdit", () => {
  test("groups edits per file, sorted, deduplicated", async () => {
    const r = await parseWorkspaceEdit(
      {
        changes: {
          "file:///w/b.ts": [edit(0, 0, 1), edit(0, 0, 1)],
          "file:///w/a.ts": [edit(2, 0, 1), edit(0, 0, 1)],
        },
      },
      rules,
    );
    expect(r.ok && r.files.map((f) => [f.path, f.edits.length])).toEqual([
      ["/w/a.ts", 2],
      ["/w/b.ts", 1],
    ]);
    expect(r.ok && r.files[0]?.edits[0]?.range.start.line).toBe(0);
  });

  test("dropEdit: left-out edits are counted and never refused; kept ones are", async () => {
    const dropEdit = async (_p: string, e: TextEdit) => e.newText === "drop";
    const r = await parseWorkspaceEdit(
      {
        changes: {
          "file:///w/node_modules/d/a.ts": [edit(0, 0, 1, "drop")],
          "file:///w/b.ts": [edit(0, 0, 1, "drop"), edit(1, 0, 1)],
        },
      },
      { ...rules, dropEdit },
    );
    expect(r).toEqual({
      ok: true,
      files: [{ path: "/w/b.ts", edits: [edit(1, 0, 1)] }],
      dropped: { edits: 2, files: 2 },
    });
    const kept = await parseWorkspaceEdit(
      { changes: { "file:///w/node_modules/d/a.ts": [edit(0, 0, 1, "drop"), edit(1, 0, 1)] } },
      { ...rules, dropEdit },
    );
    expect(kept.ok).toBe(false);
  });

  test("documentChanges win over changes", async () => {
    const r = await parseWorkspaceEdit(
      {
        changes: { "file:///w/b.ts": [edit(0, 0, 1)] },
        documentChanges: [
          { textDocument: { uri: "file:///w/a.ts", version: 1 }, edits: [edit(2, 0, 1)] },
        ],
      },
      rules,
    );
    expect(r.ok && r.files.map((f) => f.path)).toEqual(["/w/a.ts"]);
    // An empty documentChanges does not hide the changes.
    const empty = await parseWorkspaceEdit(
      { changes: { "file:///w/b.ts": [edit(0, 0, 1)] }, documentChanges: [] },
      rules,
    );
    expect(empty.ok && empty.files.map((f) => f.path)).toEqual(["/w/b.ts"]);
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

  test("a client move: edits under the new path meet the old path", async () => {
    const realpath = async (p: string) => {
      if (p === "/w/lib/b.ts") throw new Error("ENOENT");
      return p;
    };
    const r = await parseWorkspaceEdit(
      {
        changes: {
          "file:///w/src/a.ts": [edit(0, 0, 1)],
          "file:///w/lib/b.ts": [edit(3, 0, 1)],
          "file:///w/app.ts": [edit(1, 0, 1)],
        },
      },
      { ...rules, realpath, clientMove: { from: "/w/src/a.ts", to: "/w/lib/b.ts" } },
    );
    expect(r.ok && r.files.map((f) => [f.path, f.edits.map((e) => e.range.start.line)])).toEqual([
      ["/w/app.ts", [1]],
      ["/w/src/a.ts", [0, 3]],
    ]);
  });

  test("a protected file in a move says the file, in a rename the symbol", async () => {
    const we = { changes: { "file:///w/node_modules/a.ts": [edit(0, 0, 1)] } };
    const mv = await parseWorkspaceEdit(we, {
      ...rules,
      clientMove: { from: "/w/src/a.ts", to: "/w/lib/b.ts" },
    });
    expect(!mv.ok && mv.error).toContain("the file is used in node_modules/a.ts");
    const rn = await parseWorkspaceEdit(we, rules);
    expect(!rn.ok && rn.error).toContain("the symbol is used in node_modules/a.ts");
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

describe("splitWideEdits", () => {
  const text = "import a.Base;\r\n\r\nclass C extends Base { BaseX y; }\r\n";
  const wide = (newText: string): TextEdit => ({
    range: { start: { line: 0, character: 9 }, end: { line: 2, character: 20 } },
    newText,
  });

  test("a wide edit that only renames whole-word uses becomes one edit per use", () => {
    expect(splitWideEdits(text, [wide("Root;\n\nclass C extends Root")], "Base", "Root")).toEqual([
      edit(0, 9, 13, "Root"),
      edit(2, 16, 20, "Root"),
    ]);
  });

  test("other wide edits and exact edits are kept as they are", () => {
    const changed = wide("Root;\n\nclass D extends Root");
    expect(splitWideEdits(text, [changed], "Base", "Root")).toEqual([changed]);
    const exact = edit(2, 16, 20, "Root");
    expect(splitWideEdits(text, [exact], "Base", "Root")).toEqual([exact]);
    // `BaseX` is another identifier: renaming it would not match the server's text.
    const partial: TextEdit = {
      range: { start: { line: 2, character: 16 }, end: { line: 2, character: 27 } },
      newText: "Root { RootX",
    };
    expect(splitWideEdits(text, [partial], "Base", "Root")).toEqual([partial]);
  });

  test("16,000 uses in one file take a small part of the time that one scan per use takes", () => {
    const uses = 16_000;
    const line = (name: string, i: number) =>
      `export const someLongerName${i} = ${name} + ${i}; // padding padding padding`;
    const lines = Array.from({ length: uses }, (_, i) => line("widget", i));
    const text = lines.join("\n");
    const edits = lines.map((l, i) => {
      const character = l.indexOf("widget");
      return {
        range: { start: { line: i, character }, end: { line: i, character: character + 6 } },
        newText: "gadget",
      };
    });
    const started = performance.now();
    const split = splitWideEdits(text, edits, "widget", "gadget");
    const out = applyEdits(text, locateEdits(text, split) ?? []);
    // 25 s before, with a scan of the whole text per edit.
    expect(performance.now() - started).toBeLessThan(5000);
    expect(out).toBe(lines.map((_, i) => line("gadget", i)).join("\n"));
  });
});
