// The command line splitter of the MCP `groot` tool.
import { describe, expect, test } from "bun:test";
import { splitCommand } from "../../src/shell/split";

const words = (line: string) => {
  const r = splitCommand(line);
  if ("error" in r) throw new Error(r.error);
  return r.words;
};
const error = (line: string) => {
  const r = splitCommand(line);
  return "error" in r ? r.error : `no error: ${JSON.stringify(r.words)}`;
};

/** How groot quotes a word of a ready command (`q` in src/shell/shell.ts). */
const q = (word: string) =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

describe("splitCommand", () => {
  test("white space splits words; a line break counts", () => {
    expect(words("refs  mergePath\n src/a.ts:3\t--limit 5")).toEqual([
      "refs",
      "mergePath",
      "src/a.ts:3",
      "--limit",
      "5",
    ]);
    expect(words("")).toEqual([]);
    expect(words("   ")).toEqual([]);
  });

  test("nothing is expanded: $, ~, * and ? are plain characters", () => {
    expect(words("def $state")).toEqual(["def", "$state"]);
    expect(words("grep a.*b? ~/x")).toEqual(["grep", "a.*b?", "~/x"]);
    expect(words("grep foo|bar src")).toEqual(["grep", "foo|bar", "src"]);
  });

  test("single quotes: every character is literal", () => {
    expect(words("outline 'src/my file.ts'")).toEqual(["outline", "src/my file.ts"]);
    expect(words(`grep 'a "b" \\n $(x) | c'`)).toEqual(["grep", 'a "b" \\n $(x) | c']);
    expect(words("grep '' src")).toEqual(["grep", "", "src"]);
  });

  test('double quotes: literal, except \\" and \\\\', () => {
    expect(words('outline "src/my file.ts"')).toEqual(["outline", "src/my file.ts"]);
    expect(words('grep "say \\"hi\\" \\\\ \\d $x"')).toEqual(["grep", 'say "hi" \\ \\d $x']);
  });

  test("a backslash outside quotes makes the next character literal", () => {
    expect(words("outline src/my\\ file.ts")).toEqual(["outline", "src/my file.ts"]);
    expect(words("grep \\| src")).toEqual(["grep", "|", "src"]);
  });

  test("a first word groot is dropped, only the first", () => {
    expect(words("groot refs HonoRequest 'src/my dir/request.ts:12'")).toEqual([
      "refs",
      "HonoRequest",
      "src/my dir/request.ts:12",
    ]);
    expect(words("def groot")).toEqual(["def", "groot"]);
  });

  test("a shell operator outside quotes is an error that names it", () => {
    expect(error("refs mergePath | head -20")).toBe(
      'this tool runs one groot command, not a shell: remove "| head -20" (to see less, use --limit, --offset or --depth)',
    );
    for (const line of [
      "refs a && refs b",
      "refs a ; refs b",
      "refs a > out.txt",
      "refs a >> out.txt",
      "refs a 2>&1",
      "refs a < in.txt",
      "refs a &",
      "|refs a",
      "refs a >'out.txt'",
      'refs a |"head"',
    ])
      expect(error(line)).toStartWith("this tool runs one groot command, not a shell: remove ");
    // A quoted or escaped first character is a plain word.
    expect(words("def '>'x \\|y")).toEqual(["def", ">x", "|y"]);
  });

  test("a command substitution is an error", () => {
    expect(error("refs $(cat name.txt)")).toBe(
      'this tool runs one groot command, not a shell: "$(cat name.txt)" is not run; write the value itself',
    );
    expect(error("refs `cat name.txt`")).toStartWith(
      "this tool runs one groot command, not a shell",
    );
  });

  test("an unclosed quote is an error", () => {
    expect(error("outline 'src/a.ts")).toBe("unclosed ' quote in the command: outline 'src/a.ts");
    expect(error('grep "a b')).toStartWith('unclosed " quote');
  });

  test("every word that a ready command can print splits back to itself", () => {
    const hard = [
      "$state",
      "src/my dir/request.ts:12",
      "it's",
      "a'b'c",
      'say "hi"',
      "a|b",
      "x;y",
      "a&b",
      "<T>",
      "back`tick",
      "$(sub)",
      "tab\there",
      "back\\slash",
      "ünï.ts:3",
      "*",
      "~",
      "",
    ];
    for (const w of hard) expect(words(`refs ${q(w)}`)).toEqual(["refs", w]);
    expect(words(`groot def ${hard.map(q).join(" ")}`)).toEqual(["def", ...hard]);
  });
});
