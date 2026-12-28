import { describe, expect, test } from "bun:test";
import { closeOf, skipLiteral, skipSpace, withoutComments } from "../../src/providers/ts/scan";

/** The literal at the `^` of a text, which the text itself does not have. */
function literal(marked: string): string {
  const at = marked.indexOf("^");
  const text = marked.replace("^", "");
  return text.slice(at, skipLiteral(text, at));
}
/** The text from the first bracket to the one that closes it. */
const bracket = (text: string, angles = false) => {
  const at = text.search(/[([{<]/);
  return text.slice(at, closeOf(text, at, angles));
};

describe("TS source scanner", () => {
  test("strings, template strings and comments", () => {
    expect(literal(`x = ^"a\\"(" + b`)).toBe(`"a\\"("`);
    expect(literal("x = ^'it' + b")).toBe("'it'");
    // A broken string ends at the line break.
    expect(literal("x = ^'it\nb")).toBe("'it");
    const hole = "$" + "{f(`}`)}";
    expect(literal(`^\`a${hole}\\\`\nb\` + c`)).toBe(`\`a${hole}\\\`\nb\``);
    expect(literal("^// a /* b\nc")).toBe("// a /* b");
    expect(literal("a ^/* b\n// */ c")).toBe("/* b\n// */");
    expect(literal("^a")).toBe("");
  });

  test("a regex literal: escapes, classes, flags", () => {
    expect(literal("x = ^/[(/`]\\/'/gu.test(y)")).toBe("/[(/`]\\/'/gu");
    for (const before of ["(", ", ", "=> ", "return ", "[", "? ", ": ", "!", "&& ", "case "])
      expect(literal(`${before}^/a"/ `)).toBe('/a"/');
    // The token before is found over comments.
    expect(literal('x = /* b */ ^/a"/')).toBe('/a"/');
    expect(literal('[ // first\n  ^/a"/')).toBe('/a"/');
  });

  test("a division is no literal", () => {
    for (const before of [
      "b ",
      "2 ",
      "f(x) ",
      "a[0] ",
      "b! ",
      "b++ ",
      "b-- ",
      "myreturn ",
      "x.of ",
      "b /* c */ ",
    ])
      expect(literal(`${before}^/ 2, c = d / 4`)).toBe("");
    expect(literal("b // two\n  ^/ 2 / 3")).toBe("");
    // No end on the line, or a closing tag.
    expect(literal("x = ^/ 2\n/ 3")).toBe("");
    expect(literal("<b>a<^/b></b>")).toBe("");
  });

  test("the end of a comment that starts above the text", () => {
    expect(literal('*/ ^/a"/')).toBe('/a"/');
    expect(literal("*^/ a")).toBe("");
  });

  test("one long line is read as fast as many lines", () => {
    const text = (separator: string) => `{${`a: b / 2,${separator}`.repeat(20_000)}}`;
    const time = (source: string) => {
      const start = performance.now();
      expect(closeOf(source, 0, false)).toBe(source.length);
      return performance.now() - start;
    };
    // The best of several runs in turns: other work on the machine only adds time to a run.
    const best = { lines: Number.POSITIVE_INFINITY, line: Number.POSITIVE_INFINITY };
    for (let i = 0; i < 7; i++) {
      best.lines = Math.min(best.lines, time(text("\n")));
      best.line = Math.min(best.line, time(text(" ")));
    }
    // A look back to the start of the line at each `/` takes over 30 times as long.
    expect(best.line).toBeLessThan(10 * best.lines);
  });

  test("the closing bracket", () => {
    expect(bracket("(a = b / 2, c = d / 4) => {")).toBe("(a = b / 2, c = d / 4)");
    expect(bracket("(re = /[(]/, n = ')') => {")).toBe("(re = /[(]/, n = ')')");
    expect(bracket("<T = (a: A) => B, U = '>'>(x)", true)).toBe("<T = (a: A) => B, U = '>'>");
    expect(closeOf("(a", 0, false)).toBe(-1);
    expect(closeOf("(a]", 0, false)).toBe(-1);
  });

  test("white space and comments", () => {
    expect(skipSpace("  /* a */ // b\n c", 0)).toBe(16);
    expect(skipSpace(" /re/", 0)).toBe(1);
    expect(withoutComments("{ a, /* b, } */ c, // d\n 'e // f', /[/*]/ }")).toBe(
      "{ a,   c,  \n 'e // f', /[/*]/ }",
    );
  });
});
