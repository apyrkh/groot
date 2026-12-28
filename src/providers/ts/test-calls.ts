// The calls of test runners in a TS/JS file (Vitest, Jest, Mocha, Bun, node:test, Playwright):
// where one may start is found by text, its range and its callee come from the server's ranges.
import type { OutlineSymbol, OutlineTestCall, SourcePlace } from "../types";
import { lineStarts, placesOf } from "./places";
import { closeOf, skipLiteral, skipSpace, withoutComments } from "./scan";

const RUNNER = "describe|it|test|suite|context|bench";
const HOOK = "beforeAll|beforeEach|afterAll|afterEach";
/** A line may break before the `.`, not after it: `// … over it.` above `describe(` is no callee. */
const DOT = String.raw`\s*\.`;
const MODIFIERS = `(?:${DOT}(?:only|skip|todo|concurrent|sequential|fails|fixme|serial|describe|step)(?![\\w$]))*`;
/** Makes a test function: `test.each(rows)("title", fn)`, `it.skipIf(slow)(…)`. */
const MAKER = `${DOT}(?:each|for|skipIf|runIf|todoIf|if)(?![\\w$])`;

const PLACE = new RegExp(
  `(?<![\\w$.])(?:(?:${HOOK})|(?:${RUNNER})${MODIFIERS}(?:${MAKER})?)(?=\\s*[(<\`])`,
  "g",
);
const HOOK_CALLEE = new RegExp(`^(?:${HOOK})$`);
const PLAIN_CALLEE = new RegExp(`^(?:${RUNNER})${MODIFIERS}$`);
const MADE_CALLEE = new RegExp(`^(?:${RUNNER})${MODIFIERS}${MAKER}`);

/** `describe`, `test.describe.only`: holds tests, is none. */
const GROUP = /(?:^|\.)(?:describe|suite|context)(?![\w$])/;
const STEP = /\.step$/;

/** Most characters of a test title that is shown. */
const TITLE_MAX = 300;

/** The argument from `start` to the comma or the bracket that ends it; undefined without one. */
function argumentAt(text: string, start: number): { text: string; end: number } | undefined {
  let depth = 0;
  let c = start;
  while (c < text.length) {
    // A comma or a bracket inside a string or a comment is not the end of the argument.
    const skipped = skipLiteral(text, c);
    if (skipped > c) {
      c = skipped;
      continue;
    }
    const ch = text[c] as string;
    if (depth === 0 && ",)]}".includes(ch)) return { text: text.slice(start, c).trim(), end: c };
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    c++;
  }
  return undefined;
}

/** A title on one line, at most `TITLE_MAX` characters. */
function shownTitle(title: string): string {
  const line = (QUOTE.test(title) ? title : withoutComments(title)).replace(/\s*\n\s*/g, " ");
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line;
}

const QUOTE = /^["'`]/;
/** An object, an array, a number, a spread, a function, a parameter of a signature (`name: T`). */
const NO_TITLE = /^(?:[{[\d]|\.\.\.|(?:async|function)(?![\w$])|[\w$]+\s*=>|[\w$]+\s*\??\s*:)/;
const WRITTEN_FUNCTION = /=>|(?<![\w$])function(?![\w$])/;

interface Args {
  /** The first argument as written, without comments before it. */
  first: string;
  /** From the second argument to the end of the call; empty without one. */
  rest: string;
}

/** The arguments of `call` after its callee; undefined when it is no call with an argument. */
function argsOf(callee: string, call: string): Args | undefined {
  if (!call.endsWith(")")) return undefined;
  let i = skipSpace(call, callee.length);
  if (call[i] === "<") {
    i = closeOf(call, i, true);
    if (i < 0) return undefined;
    i = skipSpace(call, i);
  }
  if (call[i] !== "(") return undefined;
  const first = argumentAt(call, skipSpace(call, i + 1));
  if (!first?.text) return undefined;
  const rest = call[first.end] === "," ? call.slice(skipSpace(call, first.end + 1)) : ")";
  return { first: first.text, rest: rest === ")" ? "" : rest };
}

/**
 * Where a name of a runner comes from. `runner`: a global, an import from a runner, or `const
 * test = base.extend(…)`. `import`: from another module. `local`: declared in the file (a helper
 * that is called `context`), or a parameter (`(it) => it("x")`).
 */
type Origin = "runner" | "import" | "local";

const RUNNER_MODULE = /^(?:bun:test|node:test|vitest|mocha|@jest\/globals|@playwright\/test)$/;
const IMPORT = /^[ \t]*import\s+([^;"'`]*?)\s*from\s*["']([^"'\n]+)["']/gm;
/** Characters of a value after its name in which `.extend(` or `require(` is looked for. */
const VALUE_CHARS = 200;

/** The origin of a name in the whole file, without parameters. */
function fileOrigin(text: string, name: string): Origin {
  const word = `(?<![\\w$.])${name}(?![\\w$]|\\s*:|\\s+as\\b)`;
  const from = [...text.matchAll(IMPORT)].find((m) => new RegExp(word).test(m[1] as string))?.[2];
  if (from !== undefined) return RUNNER_MODULE.test(from) ? "runner" : "import";
  const declared = new RegExp(
    `(?<![\\w$.])(?:(?:function\\s*\\*?|class|const|let|var)\\s+${name}(?![\\w$])|(?:const|let|var)\\s*[{[][^;=]*?${word}[^;=]*[}\\]]\\s*=)`,
  ).exec(text);
  if (!declared) return "runner";
  const value = text.slice(declared.index, declared.index + VALUE_CHARS).split(";")[0] as string;
  const required = /require\(\s*["']([^"'\n]+)["']/.exec(value)?.[1];
  return /\.extend\b/.test(value) || (required && RUNNER_MODULE.test(required))
    ? "runner"
    : "local";
}

const FUNCTION_HEAD = /(?:async\s+)?(?:function\s*\*?\s*[\w$]*\s*)?/y;
const ONE_PARAMETER = /[\w$]+(?=\s*=>)/y;

/** The parameters of the function whose text starts at `from`; undefined when none does. */
function parametersAt(text: string, from: number): string | undefined {
  FUNCTION_HEAD.lastIndex = from;
  const i = from + (FUNCTION_HEAD.exec(text)?.[0].length ?? 0);
  ONE_PARAMETER.lastIndex = i;
  if (text[i] !== "(") return ONE_PARAMETER.exec(text)?.[0];
  const end = closeOf(text, i, false);
  if (end < 0) return undefined;
  const after = skipSpace(text, end);
  return /^(?:=>|[:{])/.test(text.slice(after, after + 2)) ? text.slice(i + 1, end - 1) : undefined;
}

/** True when a parameter list binds `name`: not as the key or the type of another name. */
const binds = (parameters: string, name: string) =>
  new RegExp(`(?:^|[,{[:]|\\.\\.\\.)\\s*${name}\\s*(?:[,:=?}\\]]|$)`).test(parameters);

/** Whether a call with a runner's name is a test, from its arguments and the name's origin. */
function isTest({ first, rest }: Args, modified: boolean, origin: Origin, testFile: boolean) {
  if (NO_TITLE.test(first) || parametersAt(first, 0) !== undefined) return false;
  const literal = QUOTE.test(first);
  // `test.skip(isMobile, "reason")` inside a test; a call of a helper with two strings.
  if (rest === "" ? !literal : QUOTE.test(rest)) return false;
  if (origin === "runner") return true;
  if (origin === "import" && testFile) return rest !== "" || modified;
  return literal && WRITTEN_FUNCTION.test(rest);
}

/** The shown callee of a call: without white space, comments, and the table of a maker. */
function shownCallee(callee: string): string | undefined {
  if (HOOK_CALLEE.test(callee) || PLAIN_CALLEE.test(callee)) return callee.replace(/\s+/g, "");
  // `test.each(rows)` itself is a call too; the test call is the one on its result.
  return /[)`]$/.test(callee) ? MADE_CALLEE.exec(callee)?.[0].replace(/\s+/g, "") : undefined;
}

function readTestCalls(
  lines: readonly string[],
  places: readonly SourcePlace[],
  testFile: boolean,
): OutlineTestCall[] {
  const starts = lineStarts(lines);
  const text = lines.join("\n");
  const offset = (p: SourcePlace["at"]) => (starts[p.line] ?? 0) + p.character;
  const origins = new Map<string, Origin>();
  return places.flatMap(({ at, ranges = [] }): OutlineTestCall[] => {
    const from = offset(at);
    const own = ranges.filter((r) => offset(r.start) === from);
    for (const [i, range] of own.entries()) {
      const callee = own[i - 1];
      if (!callee) continue;
      const calleeText = text.slice(from, offset(callee.end));
      const shown = shownCallee(calleeText);
      if (shown === undefined) continue;
      const args = argsOf(calleeText, text.slice(from, offset(range.end)));
      if (!args) continue;
      const name = /^\w+/.exec(shown)?.[0] as string;
      let origin = origins.get(name);
      if (!origin) origins.set(name, (origin = fileOrigin(text, name)));
      const isParameter = ranges.some((r) => {
        const start = offset(r.start);
        return start < from && binds(parametersAt(text, start) ?? "", name);
      });
      if (isParameter) origin = "local";
      if (HOOK_CALLEE.test(shown)) {
        const known = origin === "runner" || (origin === "import" && testFile);
        const signature = /^[\w$]+\s*\??\s*:/.test(args.first);
        if (signature || !(known || WRITTEN_FUNCTION.test(args.first + args.rest))) return [];
        return [{ kind: "hook", name: `${shown}()`, range: { start: at, end: range.end }, callee }];
      }
      if (!isTest(args, shown !== name, origin, testFile)) return [];
      return [
        {
          kind: GROUP.test(shown) ? "group" : STEP.test(shown) ? "step" : "test",
          name: `${shown}(${shownTitle(args.first)})`,
          range: { start: at, end: range.end },
          callee,
        },
      ];
    }
    return [];
  });
}

/** See `LanguageProvider.outlineTestCalls`. */
export const tsOutlineTestCalls = {
  find: (lines: readonly string[]) => placesOf(lines, PLACE),
  read: readTestCalls,
};

const CALLBACK = new RegExp(`^(?:(?:${RUNNER})${MODIFIERS}\\(|(?:${HOOK})\\(\\) callback$)`);

/** See `LanguageProvider.testCallback`: the servers name one `it("adds an item") callback`. */
export const tsTestCallback = (sym: OutlineSymbol): boolean => CALLBACK.test(sym.name);
