// The one wording of notes. None says to repeat the command: that starts a new server from nothing.
import { describe, expect, test } from "bun:test";
import {
  checkNotFinishedNote,
  filesUnreadRefusal,
  gapNotes,
  loadingRefusal,
  notScannedNote,
  unsearchedNotes,
  unsearchedRefusal,
  warmingNote,
} from "../../src/core/notes";
import { warmupNote } from "../../src/tools/format/workspace-symbol";

const files = [
  { path: "a.ts", mentions: 2 },
  { path: "b.ts", mentions: 1 },
];
const many = Array.from({ length: 14 }, (_, i) => ({ path: `m${i}.ts`, mentions: 1 }));
const warm = {
  projects: 120,
  loaded: 100,
  opened: 100,
  capped: true,
  projectsCapped: true,
  full: false,
  ready: true,
  ms: 0,
};

/** Every note and refusal. */
const all: string[] = [
  warmingNote(8200),
  checkNotFinishedNote(30_000),
  ...unsearchedNotes(files),
  ...unsearchedNotes(many),
  unsearchedRefusal(files, "x", false),
  unsearchedRefusal(files, "x", true),
  unsearchedRefusal(files, "x", false, "move"),
  loadingRefusal("rename", 8200),
  loadingRefusal("move", 8200),
  warmupNote(warm) ?? "",
  warmupNote({ ...warm, full: true }) ?? "",
];

describe("notes", () => {
  test("no note or refusal says repeat or retry", () => {
    for (const text of all) expect(text).not.toMatch(/repeat|retry/i);
  });

  test("files that were not read: at most 5 paths and a count", () => {
    expect(filesUnreadRefusal("move", ["a.ts"], "x")).toBe(
      'move not started, nothing written: 1 file could not be read and may use "x": a.ts. Use --dry-run for the edits known now',
    );
    expect(notScannedNote(["a.ts", "b.ts"])).toBe(
      "(not scanned for text mentions, over 8 MB: a.ts, b.ts)",
    );
    expect(unsearchedNotes([{ path: "a.ts", mentions: 0 }])[0]).toBe(
      "not searched: a.ts — over 8 MB, not read",
    );
  });

  test("what an answer may miss: every reason, in order", () => {
    const paths = many.map((f) => f.path);
    const none = { unsearched: [], walkCapped: false, unread: [], lost: [] };
    expect(gapNotes(none, (p) => p)).toEqual([]);
    expect(
      gapNotes(
        {
          unsearched: [{ path: "a.ts", mentions: 2 }],
          walkCapped: true,
          unread: paths,
          unknown: { name: "$x", files: ["build/a.js", "dist/b.js"], dirs: ["build", "dist"] },
          lost: ["the definition", "the main checkout"],
          warmingMs: 8200,
        },
        (p) => `../${p}`,
      ),
    ).toEqual([
      "not searched: ../a.ts — 2 mentions",
      "(search these files as text)",
      "(the scan stopped after 50,000 files; uses in the rest may be missing)",
      "(could not read ../m0.ts, ../m1.ts, ../m2.ts, ../m3.ts, ../m4.ts +9 more; uses there may be missing)",
      "(2 files under ../build, ../dist name \"$x\" and were not searched: groot grep '$x' ../build ../dist)",
      "(the language server gave no answer for the definition; the answer may be incomplete)",
      "(the language server gave no answer for the main checkout; the answer may be incomplete)",
      "(the language server was still loading after 8.2 s; the answer may be incomplete)",
    ]);
  });

  test("the texts", () => {
    expect(warmingNote(8200)).toBe(
      "(the language server was still loading after 8.2 s; the answer may be incomplete)",
    );
    expect(unsearchedNotes(files)).toEqual([
      "not searched: a.ts — 2 mentions",
      "not searched: b.ts — 1 mention",
      "(search these files as text)",
    ]);
    expect(unsearchedNotes(many).at(-1)).toBe("(+9 more not searched; search these files as text)");
    expect(unsearchedRefusal(files, "x", false)).toBe(
      'rename not started, nothing written: 2 files use "x" in projects that are not loaded: a.ts, b.ts. Use --dry-run for the edits known now and change the rest by hand',
    );
    expect(unsearchedRefusal(files, "x", true)).toBe(
      'rename not started, nothing written: 2 files use "x" in more separate projects than can stay loaded at once: a.ts, b.ts. Use --dry-run for the edits known now and change the rest by hand',
    );
    expect(unsearchedRefusal(files, "x", false, "move")).toStartWith(
      "move not started, nothing written: 2 files use",
    );
    expect(loadingRefusal("rename", 8200)).toBe(
      "rename not started, nothing written: the language server was still loading after 8.2 s, so the edit could be incomplete. Use --dry-run for the edits known now",
    );
    expect(warmupNote(warm)).toBe(
      "(searched 100 of 120 projects; use a longer query, or rg for the rest)",
    );
    expect(checkNotFinishedNote(30_000)).toBe(
      "(the type check did not finish in 30 s; errors may be missing)",
    );
  });
});
