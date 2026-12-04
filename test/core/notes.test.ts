// The wording of notes: the MCP server may say "repeat the call", a one-shot process must not.
import { describe, expect, test } from "bun:test";
import { dryRunWord, unsearchedNotes, unsearchedRefusal } from "../../src/core/notes";
import { warmupNote } from "../../src/tools/format/workspace-symbol";

const files = [
  { path: "a.ts", mentions: 2 },
  { path: "b.ts", mentions: 1 },
];

describe("notes in a long-lived server", () => {
  test("not searched files: repeat the call", () => {
    expect(unsearchedNotes(files, "x", false).at(-1)).toBe(
      "(repeat the call to load them, 1 more call)",
    );
  });
  test("refusal: repeat the call, dryRun=true", () => {
    expect(unsearchedRefusal(files, "x", false)).toContain("Repeat the call to load them");
    expect(dryRunWord(false)).toBe("dryRun=true");
  });
});

describe("notes in a one-shot process", () => {
  test("not searched files: no repeat, search as text", () => {
    for (const tooMany of [false, true])
      expect(unsearchedNotes(files, "x", tooMany, true).at(-1)).toBe(
        "(one groot run did not load these projects, and a repeat does not get further; search these files as text)",
      );
  });
  test("a move refusal names --dry-run and no MCP rename", () => {
    const text = unsearchedRefusal(files, "x", false, true, "move");
    expect(text).toStartWith("move not started, nothing written: 2 files use");
    expect(text).toEndWith("use --dry-run for the edits known now and change the rest by hand");
    expect(dryRunWord(true)).toBe("--dry-run");
  });
  test("symbols: one run loads no more", () => {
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
    expect(warmupNote(warm)).toBe("(searched 100 of 120 projects; repeat the call to load more)");
    expect(warmupNote(warm, true)).toBe(
      "(searched 100 of 120 projects; one groot run loads no more: use a longer query, or rg for the rest)",
    );
  });
});
