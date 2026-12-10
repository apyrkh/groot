import { describe, expect, test } from "bun:test";
import {
  checkKinds,
  endThread,
  finishProject,
  formatStats,
  GROOT_COMMANDS,
  grootMcpKey,
  grootSegments,
  grootShellCommands,
  isSymbolPattern,
  newScanState,
  processLine,
  projectMatches,
  shellCodeRead,
  shellRename,
  shellSearches,
  shellSearchPatterns,
  shellTouchesTsJs,
  shellTsJsReads,
  splitCommand,
} from "../../bench/usage-scan";
import {
  type CallRec,
  findLists,
  followUps,
  grootFiles,
  navShares,
  newFollowStats,
  quantile,
  samePath,
} from "../../bench/usage-scan-calls";
import { COMMANDS } from "../../src/shell/shell";

describe("splitCommand", () => {
  test("splits on unquoted separators only", () => {
    const s = splitCommand(`cd a && rg 'x|y' src | head -5; ls`);
    expect(s.map((x) => x.sep)).toEqual(["", "&&", "|", ";"]);
    expect(s[1]?.words).toEqual(["rg", "x|y", "src"]);
  });
});

describe("grootShellCommands", () => {
  test("finds groot at the start and after separators", () => {
    expect(grootShellCommands("groot refs a.ts 3 foo")).toEqual(["refs"]);
    expect(
      grootShellCommands("cd app && groot def a.ts 3 foo; echo x | groot outline b.ts"),
    ).toEqual(["def", "outline"]);
    expect(grootShellCommands("FOO=1 groot map")).toEqual(["map"]);
    expect(grootShellCommands("groot brief foo && groot check a.ts; groot at a.ts:3")).toEqual([
      "brief",
      "check",
      "at",
    ]);
  });
  test("knows every command of the shell table", () => {
    for (const c of Object.keys(COMMANDS)) expect(GROOT_COMMANDS).toContain(c);
  });
  test("an MCP call of the groot tool is counted by its command", () => {
    expect(grootMcpKey("groot", { command: "groot refs foo" })).toBe("groot refs");
    expect(grootMcpKey("groot", { command: " hover foo a.ts:3" })).toBe("groot hover");
    expect(grootMcpKey("groot", { command: "groot --help" })).toBe("groot");
    expect(grootMcpKey("groot", {})).toBe("groot");
    expect(grootMcpKey("groot_status", {})).toBe("groot_status");
    expect(grootMcpKey("lsp_references", { command: "x" })).toBe("lsp_references");
  });
  test("ignores mentions and unknown commands", () => {
    expect(grootShellCommands(`echo "groot refs"`)).toEqual([]);
    expect(grootShellCommands("groot --help")).toEqual([]);
    expect(grootShellCommands("ls groot")).toEqual([]);
    expect(grootShellCommands("git commit -m 'groot refs fix'")).toEqual([]);
    expect(grootShellCommands("cat /x/groot/a.ts")).toEqual([]);
    expect(grootShellCommands("groot def X | head")).toEqual(["def"]);
  });
});

describe("shellSearchPatterns", () => {
  test("rg, grep and git grep with flags", () => {
    expect(shellSearchPatterns("rg -n -g '*.ts' fooBar src")).toEqual(["fooBar"]);
    expect(shellSearchPatterns("grep -rn 'a_b\\|CamelCase' .")).toEqual(["a_b\\|CamelCase"]);
    expect(shellSearchPatterns("git grep -e useThing")).toEqual(["useThing"]);
    expect(shellSearchPatterns("cd x && rg --files")).toEqual([]);
    expect(shellSearchPatterns("rg -e fooBar -e bazQux")).toEqual(["fooBar"]);
    expect(shellSearchPatterns('rg -n "fooBar" | grep bar')).toEqual(["fooBar"]);
  });
  test("skips output filters after a pipe", () => {
    expect(shellSearchPatterns("bun test | grep fail")).toEqual([]);
    expect(shellSearchPatterns("ls; rg foo_bar")).toEqual(["foo_bar"]);
  });
});

describe("isSymbolPattern", () => {
  test("identifiers", () => {
    expect(isSymbolPattern("fooBar")).toBe(true);
    expect(isSymbolPattern("snake_case")).toBe(true);
    expect(isSymbolPattern("Capitalized")).toBe(true);
    expect(isSymbolPattern("\\bfooBar\\b")).toBe(true);
    expect(isSymbolPattern("fooBar|BazQux")).toBe(true);
    expect(isSymbolPattern("fooBar\\|baz_qux")).toBe(true);
  });
  test("not identifiers", () => {
    expect(isSymbolPattern("todo")).toBe(false);
    expect(isSymbolPattern("fooBar.*baz")).toBe(false);
    expect(isSymbolPattern("fooBar baz")).toBe(false);
    expect(isSymbolPattern("aB")).toBe(false);
    expect(isSymbolPattern("")).toBe(false);
  });
});

describe("shellCodeRead", () => {
  test("whole and partial reads of code files", () => {
    expect(shellCodeRead("cat src/a.ts")).toEqual({ whole: true });
    expect(shellCodeRead("nl src/a.ts | head")).toEqual({ whole: true });
    expect(shellCodeRead("sed -n '1,40p' src/a.tsx")).toEqual({ whole: false });
    expect(shellCodeRead("head -n 20 a.py")).toEqual({ whole: false });
    expect(shellCodeRead("cat a.ts b.ts")).toEqual({ whole: true });
  });
  test("not code reads", () => {
    expect(shellCodeRead("cat README.md")).toBeNull();
    expect(shellCodeRead("rg x | head -5 a.ts")).toBeNull();
    expect(shellCodeRead("cat > a.ts <<'EOF'")).toBeNull();
    expect(shellCodeRead("sed -i 's/a/b/' a.ts")).toBeNull();
  });
});

describe("shellRename", () => {
  test("identifier swaps", () => {
    expect(shellRename("sed -i '' 's/oldName/newName/g' src/a.ts")).toEqual({ multi: false });
    expect(shellRename("sed -i 's/\\boldName\\b/newName/g' a.ts b.ts")).toEqual({ multi: true });
    expect(shellRename("rg -l oldName | xargs sed -i 's/oldName/newName/g'")).toEqual({
      multi: true,
    });
    expect(shellRename("perl -pi -e 's/oldName/newName/g' src/*.ts")).toEqual({ multi: true });
  });
  test("not swaps", () => {
    expect(shellRename("sed -i 's/foo bar/baz/' a.ts")).toBeNull();
    expect(shellRename("sed 's/oldName/newName/g' a.ts")).toBeNull();
    expect(shellRename("sed -i 's/same/same/' a.ts")).toBeNull();
  });
});

describe("checkKinds", () => {
  test("kinds", () => {
    expect(checkKinds("cd x && bun run verify")).toEqual(["verify"]);
    expect(checkKinds("bun check")).toEqual(["typecheck"]);
    expect(checkKinds("npx tsc --noEmit | tail")).toEqual(["typecheck"]);
    expect(checkKinds("bun test test/a.test.ts")).toEqual(["test"]);
    expect(checkKinds("pnpm run lint && pnpm build")).toEqual(["lint", "build"]);
    expect(checkKinds(`git commit -m "run tests"`)).toEqual([]);
  });
});

describe("shellTouchesTsJs", () => {
  test("file names, not globs", () => {
    expect(shellTouchesTsJs("cat src/a.ts")).toBe(true);
    expect(shellTouchesTsJs("rg x --include=*.ts")).toBe(false);
    expect(shellTouchesTsJs("cat a.json")).toBe(false);
  });
});

const use = (id: string, name: string, input: object, extra = "") =>
  JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-05T10:00:00Z",
    ...(extra ? { isSidechain: true } : {}),
    message: { content: [{ type: "tool_use", id, name, input }] },
  });
const result = (id: string, text: string, isError = false) =>
  JSON.stringify({
    type: "user",
    message: {
      content: [{ type: "tool_result", tool_use_id: id, content: text, is_error: isError }],
    },
  });

describe("habits for the rescan", () => {
  test("whole-file reads, range reads after a groot answer, bare-identifier searches", () => {
    const st = newScanState();
    const lines = [
      use("1", "Bash", { command: "cat src/a.ts" }),
      use("2", "Read", { file_path: "/w/src/b.tsx" }),
      use("3", "Bash", { command: "sed -n 1,400p src/c.ts" }),
      use("4", "Read", { file_path: "/w/src/d.ts", limit: 40 }),
      use("5", "Bash", { command: "groot def mergePath" }),
      result(
        "5",
        "mergePath → src/utils/url.ts:40:17 (lines 40-52)\n  export function mergePath() {",
      ),
      use("6", "Bash", { command: "ls" }),
      use("7", "Bash", { command: "sed -n 30,60p src/utils/url.ts" }),
      use("8", "Read", { file_path: "/w/src/utils/url.ts", offset: 80, limit: 20 }),
      use("9", "Read", { file_path: "/w/src/other.ts", offset: 10 }),
      use("10", "Bash", { command: "rg -n mergePath src" }),
      use("11", "Bash", { command: 'rg "foo\\(" src/a.ts' }),
    ];
    for (const l of lines) processLine(l, "s1", st);
    const s = finishProject(st);
    expect(s.wholeTsJsReads).toBe(3);
    // 7 and 8 read parts of the file that the answer of 5 named; 9 reads another file.
    expect(s.follow.rangeAfterGroot).toBe(2);
    expect(s.searches.shellBareFolder).toBe(1);
    expect(formatStats("x", s)).toContain(
      "habits for the rescan: whole-file TS/JS reads 3; range reads after a groot answer that names the file 2; rg/grep of one bare identifier over a folder 1",
    );
  });

  test("a range read more than 3 calls after the answer does not count", () => {
    const st = newScanState();
    const lines = [
      use("1", "Bash", { command: "groot outline src/a.ts" }),
      result("1", "src/a.ts — 2 symbols\n  3  function a"),
      use("2", "Bash", { command: "ls" }),
      use("3", "Bash", { command: "ls" }),
      use("4", "Bash", { command: "ls" }),
      use("5", "Bash", { command: "sed -n 3,9p src/a.ts" }),
    ];
    for (const l of lines) processLine(l, "s1", st);
    expect(finishProject(st).follow.rangeAfterGroot).toBe(0);
  });
});

describe("processLine", () => {
  test("counts a synthetic session", () => {
    const st = newScanState();
    const lines = [
      use("1", "Bash", { command: "groot refs a.ts 3 foo" }),
      result("1", "x".repeat(40), true),
      use("2", "Bash", { command: "groot def a.ts 3 foo" }, "sub"),
      result("2", "y".repeat(80)),
      use("3", "Bash", { command: "cat src/a.ts" }),
      result("3", "z".repeat(400)),
      use("4", "Read", { file_path: "src/b.ts", limit: 50 }),
      result("4", "w".repeat(40)),
      use("5", "Grep", { pattern: "fooBar" }),
      use("6", "mcp__groot__lsp_references", {}),
      use("7", "Bash", { command: "bun check" }),
      result("7", "src/a.ts: error TS2345: bad", true),
      use("7", "Bash", { command: "bun check" }),
    ];
    for (const l of lines) processLine(l, "s1", st);
    processLine("not json", "s1", st);
    const s = finishProject(st);
    expect(s.sessions).toBe(1);
    expect(s.toolCalls).toBe(7);
    expect(s.subagentCalls).toBe(1);
    expect(s.tsJsSessions).toBe(1);
    expect(s.grootShell.refs).toEqual({ main: 1, sub: 0, err: 1, piped: 0, devnull: 0 });
    expect(s.grootShell.def).toEqual({ main: 0, sub: 1, err: 0, piped: 0, devnull: 0 });
    expect(s.grootShellSessions).toBe(1);
    expect(s.grootMcp).toEqual({ lsp_references: 1 });
    expect(s.reads.shell).toEqual({ calls: 1, chars: 400, whole: 1 });
    expect(s.reads.readTool).toEqual({ calls: 1, chars: 40, whole: 0 });
    expect(s.reads.grootShell).toEqual({ calls: 1, chars: 80, whole: 0 });
    expect(s.searches.grepTool).toBe(1);
    expect(s.searches.grepToolSymbol).toBe(1);
    expect(s.checks.typecheck).toEqual({ runs: 1, failed: 1, typeErrors: 1 });
  });

  test("period filter drops lines outside it", () => {
    const st = newScanState(Date.parse("2026-12-06T00:00:00Z"));
    processLine(use("1", "Bash", { command: "groot refs a.ts 3 foo" }), "s1", st);
    expect(finishProject(st).sessions).toBe(0);
  });
});

describe("heredoc and groot segments", () => {
  test("a groot command inside a heredoc is not counted", () => {
    const cmd = "cat > notes.md <<'EOF'\nrun groot def Foo\ngroot outline a.ts\nEOF\ngroot def Bar";
    expect(grootShellCommands(cmd)).toEqual(["def"]);
    expect(grootSegments(cmd)[0]?.args).toEqual(["Bar"]);
  });
  test("the rest of the heredoc opening line stays", () => {
    const cmd = "cat <<EOF | groot def Foo\nbody\nEOF";
    expect(grootShellCommands(cmd)).toEqual(["def"]);
  });
  test("a search pattern that starts with < is not a redirection", () => {
    expect(shellSearches('rg "<Button" src')[0]?.pattern).toBe("<Button");
    expect(shellSearches("rg x src 2>/dev/null")[0]?.pattern).toBe("x");
  });
  test("a pipe into head, tail, rg or grep, and 2>/dev/null", () => {
    for (const f of ["head -5", "tail -n 3", "rg x", "grep x"])
      expect(grootSegments(`groot def Foo | ${f}`)[0]?.piped).toBe(true);
    expect(grootSegments("groot def Foo | wc -l")[0]?.piped).toBe(false);
    expect(grootSegments("groot def Foo")[0]?.piped).toBe(false);
    expect(grootSegments("groot def Foo 2>/dev/null | head")[0]).toMatchObject({
      piped: true,
      devnull: true,
    });
    expect(grootSegments("groot def Foo 2>&1")[0]).toMatchObject({ devnull: false });
  });
  test("redirections are not arguments; a loop body and a path to groot count", () => {
    expect(grootSegments("groot outline a.ts > out.txt")[0]?.args).toEqual(["a.ts"]);
    expect(grootShellCommands("for f in a b; do groot outline $f; done")).toEqual(["outline"]);
    expect(grootShellCommands("./node_modules/.bin/groot refs Foo")).toEqual(["refs"]);
  });
});

describe("shell reads and searches", () => {
  test("TS/JS reads with their files, by segment", () => {
    expect(shellTsJsReads("cat a.ts && sed -n '1,9p' b.tsx; head -5 c.js | rg x")).toEqual([
      { at: 0, files: ["a.ts"], whole: true },
      { at: 1, files: ["b.tsx"], whole: true },
      { at: 2, files: ["c.js"], whole: false },
    ]);
    expect(shellTsJsReads("tail -n 20 a.ts")).toEqual([{ at: 0, files: ["a.ts"], whole: false }]);
    // A reader piped into a range is a range read; from line 1 to the end only with `sed -n 1,Np`.
    expect(shellTsJsReads("nl -ba a.ts | sed -n '40,80p'")).toEqual([
      { at: 0, files: ["a.ts"], whole: false },
    ]);
    expect(shellTsJsReads("cat -n a.ts | head -50")).toEqual([
      { at: 0, files: ["a.ts"], whole: false },
    ]);
    expect(shellTsJsReads("nl -ba a.ts | sed -n 1,400p")).toEqual([
      { at: 0, files: ["a.ts"], whole: true },
    ]);
    expect(shellTsJsReads("sed -n '30,60p' a.ts")).toEqual([
      { at: 0, files: ["a.ts"], whole: false },
    ]);
    expect(shellTsJsReads("cat README.md; cat > a.ts <<'EOF'\nx\nEOF")).toEqual([]);
  });
  test("a search aimed at docs is marked", () => {
    expect(shellSearches("rg foo docs/")[0]?.noncode).toBe(true);
    expect(shellSearches("rg foo README.md")[0]?.noncode).toBe(true);
    expect(shellSearches("rg -g '*.md' foo")[0]?.noncode).toBe(true);
    expect(shellSearches("rg foo src")[0]?.noncode).toBe(false);
    expect(shellSearches("rg -g '*.ts' foo docs")[0]?.noncode).toBe(false);
    expect(shellSearches("rg foo a.ts")[0]?.noncode).toBe(false);
  });
  test("one bare identifier over a folder or no path: a search for uses by hand", () => {
    const bare = (cmd: string) => shellSearches(cmd)[0]?.bareFolder;
    expect(bare("rg -n mergePath src")).toBe(true);
    expect(bare("rg mergePath")).toBe(true);
    expect(bare("grep -rn mergePath src packages")).toBe(true);
    expect(bare('rg "foo\\(" src/a.ts')).toBe(false);
    expect(bare("rg mergePath src/a.ts")).toBe(false);
    expect(bare("rg 'a|b' src")).toBe(false);
    expect(bare("rg mergePath docs")).toBe(false);
  });
});

describe("projectMatches", () => {
  test("groot and groot-mcp select both folder keys, and only those", () => {
    const old = "-Users-a-b-groot-mcp";
    const now = "-Users-a-b-groot";
    for (const f of ["groot", "groot-mcp"]) {
      expect(projectMatches(old, [f])).toBe(true);
      expect(projectMatches(now, [f])).toBe(true);
      expect(projectMatches("-Users-a-b-groot-foo", [f])).toBe(false);
      expect(projectMatches("-Users-a-groot-b", [f])).toBe(false);
    }
  });
  test("other text is a substring; no filter selects all", () => {
    expect(projectMatches("-Users-a-usage-app", ["usage"])).toBe(true);
    expect(projectMatches("-Users-a-other", ["usage"])).toBe(false);
    expect(projectMatches("-Users-a-other", [])).toBe(true);
  });
});

const LIST =
  '3 matches for "createItem"; run one:\n' +
  "groot def createItem src/a.ts:12   # createItem\n" +
  "groot def createItem ../x/src/a.ts:12   # createItem\n" +
  "groot def createItem src/b.ts:7   # Box.createItem\n";

describe("findLists", () => {
  test("the list of today's answer, and the cut form", () => {
    expect(findLists(`cd x\n${LIST}`)).toEqual([
      { name: "createItem", files: ["src/a.ts", "../x/src/a.ts", "src/b.ts"] },
    ]);
    const cut =
      'at least 12 matches for "run"; the search was cut, so more may exist; run one:\n' +
      "groot def run src/c.ts:1   # run\n+9 more (0 in tests): add a file, e.g. groot def run <file>\n";
    expect(findLists(cut)).toEqual([{ name: "run", files: ["src/c.ts"] }]);
    expect(findLists("1 match for x")).toEqual([]);
  });
});

const rec = (items: CallRec["items"], lists: CallRec["lists"] = []): CallRec => ({
  ts: 0,
  items,
  lists,
});
const list = { name: "createItem", files: ["src/a.ts", "src/b.ts"] };

describe("followUps: lists", () => {
  test("ran a suggested command", () => {
    const out = newFollowStats();
    followUps(
      [
        rec([{ k: "groot", cmd: "def", args: ["createItem"], files: [] }], [list]),
        rec([{ k: "search", pattern: "other" }]),
        rec([{ k: "groot", cmd: "def", args: ["createItem", "src/a.ts:12"], files: ["src/a.ts"] }]),
      ],
      out,
    );
    expect(out.lists).toEqual({ total: 1, ran: 1, byHand: 0, none: 0 });
  });
  test("read or searched by hand", () => {
    const a = newFollowStats();
    followUps([rec([], [list]), rec([{ k: "search", pattern: "createItem" }])], a);
    expect(a.lists).toEqual({ total: 1, ran: 0, byHand: 1, none: 0 });
    const b = newFollowStats();
    followUps([rec([], [list]), rec([{ k: "read", files: ["../x/src/b.ts"] }])], b);
    expect(b.lists.byHand).toBe(1);
  });
  test("nothing related, also when the related call is the fourth", () => {
    const out = newFollowStats();
    const other = rec([{ k: "read", files: ["src/z.ts"] }]);
    followUps(
      [rec([], [list]), other, other, other, rec([{ k: "read", files: ["src/a.ts"] }])],
      out,
    );
    expect(out.lists).toEqual({ total: 1, ran: 0, byHand: 0, none: 1 });
  });
});

describe("followUps: same-file read", () => {
  const outline = (f: string): CallRec["items"][number] => ({
    k: "groot",
    cmd: "outline",
    args: [f],
    files: [f],
  });
  test("outline then sed -n of the same file counts; another file does not", () => {
    const out = newFollowStats();
    followUps(
      [
        rec([outline("src/a.ts")]),
        rec([{ k: "read", files: ["./src/a.ts"] }]),
        rec([outline("src/b.ts")]),
        rec([{ k: "read", files: ["src/c.ts"] }]),
      ],
      out,
    );
    expect(out.sameFile.outline).toEqual({ calls: 2, known: 2, followed: 1 });
  });
  test("a later part of the same call counts; an earlier part does not", () => {
    const out = newFollowStats();
    followUps(
      [
        rec([outline("src/a.ts"), { k: "read", files: ["src/a.ts"] }]),
        rec([{ k: "read", files: ["src/b.ts"] }, outline("src/b.ts")]),
      ],
      out,
    );
    expect(out.sameFile.outline).toEqual({ calls: 2, known: 2, followed: 1 });
  });
  test("a call without a known file is not counted as known", () => {
    const out = newFollowStats();
    followUps([rec([{ k: "groot", cmd: "refs", args: ["Foo"], files: [] }])], out);
    expect(out.sameFile.refs).toEqual({ calls: 1, known: 0, followed: 0 });
  });
  test("files from the arguments", () => {
    expect(grootFiles("at", ["src/a.ts:10"])).toEqual(["src/a.ts"]);
    expect(grootFiles("grep", ["Foo", "src/a.ts", "src"])).toEqual(["src/a.ts"]);
    expect(grootFiles("def", ["Foo", "src/a.ts:3"])).toEqual(["src/a.ts"]);
    expect(grootFiles("outline", ["--depth", "1", "a.ts"])).toEqual(["a.ts"]);
    expect(samePath("../src/a.ts", "x/src/a.ts")).toBe(true);
    expect(samePath("src/a.ts", "src/b.ts")).toBe(false);
  });
});

describe("share, durations and a synthetic session", () => {
  test("shares of a pair and of the total", () => {
    const s = navShares({
      grootRead: 1,
      grootSearch: 1,
      grootCheck: 2,
      oldRead: 3,
      oldSearch: 9,
      oldCheck: 2,
    });
    expect(s.read).toEqual([1, 4]);
    expect(s.search).toEqual([1, 10]);
    expect(s.check).toEqual([2, 4]);
    expect(s.total).toEqual([4, 18]);
  });
  test("quantiles", () => {
    expect(quantile([], 0.5)).toBeUndefined();
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(6);
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });

  const useAt = (id: string, ts: string, name: string, input: object, sub = false) =>
    JSON.stringify({
      type: "assistant",
      timestamp: ts,
      ...(sub ? { isSidechain: true } : {}),
      message: { content: [{ type: "tool_use", id, name, input }] },
    });
  const resultAt = (id: string, ts: string, text: string) =>
    JSON.stringify({
      type: "user",
      timestamp: ts,
      message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] },
    });
  const run = (lines: string[][]) => {
    const st = newScanState();
    for (const thread of lines) {
      for (const l of thread) processLine(l, "s1", st);
      endThread(st);
    }
    return finishProject(st);
  };

  test("a session over two days: counts, shares, lists, follow-ups, durations", () => {
    const d1 = "2026-12-05T10:00:00.000Z";
    const d1b = "2026-12-05T10:00:01.500Z";
    const d2 = "2026-12-06T10:00:00.000Z";
    const s = run([
      [
        useAt(
          "1",
          d1,
          "Bash",
          { command: "cd x && groot def createItem 2>/dev/null | head -5" },
          true,
        ),
        resultAt("1", d1b, LIST),
        useAt("2", d1, "Bash", { command: "rg createItem src" }, true),
        resultAt("2", d1, "src/a.ts:1: x"),
        useAt("3", d2, "Bash", { command: "groot outline src/a.ts; sed -n '1,9p' src/a.ts" }, true),
        resultAt("3", d2, "src/a.ts — 3 symbols"),
        useAt("4", d2, "Read", { file_path: "src/z.ts" }, true),
        useAt("5", d2, "Bash", { command: "bun check; rg x docs/" }, true),
        useAt("6", d2, "Bash", { command: "groot check a.ts && groot refs Foo && echo hi" }, true),
      ],
      [
        // a subagent file is its own thread: the read here is not "next" to the call above
        useAt("7", d2, "Bash", { command: "cat src/a.ts" }, true),
      ],
    ]);
    expect(s.grootShell.def).toMatchObject({ sub: 1, piped: 1, devnull: 1 });
    expect(s.nav["2026-12-05"]).toMatchObject({ grootRead: 1, oldSearch: 1, oldRead: 0 });
    expect(s.nav["2026-12-06"]).toEqual({
      grootRead: 1,
      grootSearch: 1,
      grootCheck: 1,
      oldRead: 3,
      oldSearch: 0,
      oldCheck: 1,
    });
    expect(s.follow.lists).toEqual({ total: 1, ran: 0, byHand: 1, none: 0 });
    expect(s.follow.sameFile.outline).toEqual({ calls: 1, known: 1, followed: 1 });
    expect(s.grootOnly.callSecs).toEqual([1.5]);
    expect(s.grootOnly.segSecs).toEqual([1.5]);
  });

  test("a mixed call is left out of the durations", () => {
    const t = "2026-12-05T10:00:00.000Z";
    const s = run([
      [
        useAt("1", t, "Bash", { command: "groot def Foo; bun test" }),
        resultAt("1", "2026-12-05T10:00:09.000Z", "x"),
        useAt("2", t, "Bash", { command: "groot def Foo; groot outline a.ts" }),
        resultAt("2", "2026-12-05T10:00:02.000Z", "x"),
      ],
    ]);
    expect(s.grootOnly.callSecs).toEqual([2]);
    expect(s.grootOnly.segSecs).toEqual([1]);
  });

  test("the output of the report holds counts only", () => {
    const t = "2026-12-05T10:00:00.000Z";
    const s = run([
      [
        useAt("1", t, "Bash", { command: "groot outline src/secret-name.ts" }),
        resultAt("1", t, "secret-name — 1 symbol"),
      ],
    ]);
    const text = formatStats("p", s);
    expect(text).not.toContain("secret-name");
    expect(text).toContain("share of TS/JS navigation");
  });
});
