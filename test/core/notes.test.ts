// The one wording of notes. A process that stays alive (no front end runs one) may add one clause,
// `repeat the command …`; the shell command never says it.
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

/** Every note and refusal, in the form of a one-shot process or of one that stays alive. */
const all = (oneShot: boolean): string[] => [
  warmingNote(8200, oneShot),
  checkNotFinishedNote(30_000),
  ...unsearchedNotes(files, false, oneShot),
  ...unsearchedNotes(many, false, oneShot),
  ...unsearchedNotes(files, true, oneShot),
  unsearchedRefusal(files, "x", false, oneShot),
  unsearchedRefusal(files, "x", true, oneShot),
  unsearchedRefusal(files, "x", false, oneShot, "move"),
  loadingRefusal("rename", 8200, oneShot),
  loadingRefusal("move", 8200, oneShot),
  warmupNote(warm, oneShot) ?? "",
  warmupNote({ ...warm, full: true }, oneShot) ?? "",
];

describe("notes in a one-shot process", () => {
  test("no note or refusal says repeat or retry", () => {
    for (const text of all(true)) expect(text).not.toMatch(/repeat|retry/i);
  });

  test("files that were not read: at most 5 paths and a count", () => {
    expect(filesUnreadRefusal("move", ["a.ts"], "x")).toBe(
      'move not started, nothing written: 1 file could not be read and may use "x": a.ts. Use --dry-run for the edits known now',
    );
    expect(notScannedNote(["a.ts", "b.ts"])).toBe(
      "(not scanned for text mentions, over 8 MB: a.ts, b.ts)",
    );
    expect(unsearchedNotes([{ path: "a.ts", mentions: 0 }], false)[0]).toBe(
      "not searched: a.ts — over 8 MB, not read",
    );
  });

  test("what an answer may miss: every reason, in order", () => {
    const paths = many.map((f) => f.path);
    const none = { unsearched: [], tooMany: false, walkCapped: false, unread: [], lost: [] };
    expect(gapNotes(none, (p) => p)).toEqual([]);
    expect(
      gapNotes(
        {
          unsearched: [{ path: "a.ts", mentions: 2 }],
          tooMany: false,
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
    expect(warmingNote(8200, true)).toBe(
      "(the language server was still loading after 8.2 s; the answer may be incomplete)",
    );
    expect(unsearchedNotes(files, false, true)).toEqual([
      "not searched: a.ts — 2 mentions",
      "not searched: b.ts — 1 mention",
      "(search these files as text)",
    ]);
    expect(unsearchedNotes(many, false, true).at(-1)).toBe(
      "(+9 more not searched; search these files as text)",
    );
    expect(unsearchedRefusal(files, "x", false, true)).toBe(
      'rename not started, nothing written: 2 files use "x" in projects that are not loaded: a.ts, b.ts. Use --dry-run for the edits known now and change the rest by hand',
    );
    expect(unsearchedRefusal(files, "x", false, true, "move")).toStartWith(
      "move not started, nothing written: 2 files use",
    );
    expect(loadingRefusal("rename", 8200, true)).toBe(
      "rename not started, nothing written: the language server was still loading after 8.2 s, so the edit could be incomplete. Use --dry-run for the edits known now",
    );
    expect(warmupNote(warm, true)).toBe(
      "(searched 100 of 120 projects; use a longer query, or rg for the rest)",
    );
    expect(checkNotFinishedNote(30_000)).toBe(
      "(the type check did not finish in 30 s; errors may be missing)",
    );
  });
});

describe("notes in a process that stays alive", () => {
  test("where a text differs from the one-shot text, it adds the clause repeat the command", () => {
    const short = all(true);
    let differ = 0;
    for (const [i, long] of all(false).entries()) {
      if (long === short[i]) continue;
      differ++;
      expect(long.toLowerCase()).toContain("repeat the command");
      expect(long.length).toBeGreaterThan((short[i] as string).length);
    }
    expect(differ).toBeGreaterThan(5);
  });

  test("what an answer may miss: every reason, in order", () => {
    const paths = many.map((f) => f.path);
    const none = { unsearched: [], tooMany: false, walkCapped: false, unread: [], lost: [] };
    expect(gapNotes(none, (p) => p)).toEqual([]);
    expect(
      gapNotes(
        {
          unsearched: [{ path: "a.ts", mentions: 2 }],
          tooMany: false,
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
    expect(warmingNote(8200, false)).toBe(
      "(the language server was still loading after 8.2 s; the answer may be incomplete; repeat the command)",
    );
    expect(unsearchedNotes(files, false, false).at(-1)).toBe(
      "(repeat the command to load them, 1 more call; or search these files as text)",
    );
    expect(unsearchedNotes(many, false, false).at(-1)).toBe(
      "(+9 more not searched; repeat the command to load them, 2 more calls; or search these files as text)",
    );
    // More projects than can stay loaded: a repeat does not help, so it is not offered.
    expect(unsearchedNotes(files, true, false).at(-1)).toBe("(search these files as text)");
    expect(unsearchedRefusal(files, "x", false, false)).toEndWith(
      ": a.ts, b.ts. Repeat the command to load them (1 more call), or use --dry-run for the edits known now and change the rest by hand",
    );
    expect(unsearchedRefusal(files, "x", true, false)).toEndWith(
      ": a.ts, b.ts. Use --dry-run for the edits known now and change the rest by hand",
    );
    expect(loadingRefusal("move", 8200, false)).toEndWith(
      "Use --dry-run for the edits known now, or repeat the command",
    );
    expect(warmupNote(warm, false)).toBe(
      "(searched 100 of 120 projects; repeat the command to load more, or use a longer query, or rg for the rest)",
    );
  });
});
