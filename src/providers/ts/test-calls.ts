// The calls of test runners in a TS/JS file (Vitest, Jest, Mocha, Bun, node:test, Playwright):
// where one may start is found by text, its range and its callee come from the server's ranges.
import type {
  OutlineSymbol,
  OutlineTestCall,
  SourcePlace,
  SourcePosition,
  SourceRange,
} from "../types";
import { lineStarts, placesOf } from "./places";
import { closeOf, skipLiteral, skipSpace, withoutComments } from "./scan";

/** Jest and Jasmine: `x` skips, `f` runs alone. Globals, so an import from elsewhere is a helper. */
const SHORT = "xdescribe|fdescribe|xit|fit|xtest";
const RUNNER = `describe|it|test|suite|context|bench|${SHORT}`;
/** `before` and `after` (Mocha, node:test) are ordinary words too: see `isHook`. */
const HOOK_NAME = "beforeAll|beforeEach|afterAll|afterEach|before|after";
/** A line may break before the `.`, not after it: `// … over it.` above `describe(` is no callee. */
const DOT = String.raw`\s*\.`;
const HOOK = `(?:(?:test|it)${DOT})?(?:${HOOK_NAME})(?![\\w$])`;
const MODIFIERS = `(?:${DOT}(?:only|skip|todo|concurrent|sequential|fails|failing|fixme|serial|describe|step)(?![\\w$]))*`;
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
const GROUP = /(?:^|\.)(?:[xf]?describe|suite|context)(?![\w$])/;
const SHORT_NAME = new RegExp(`^(?:${SHORT})$`);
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
 * test = base.extend(…)`. `import`: from another module. `local`: declared around the call (a
 * helper that is called `context`), or a parameter (`(it) => it("x")`).
 */
type Origin = "runner" | "import" | "local";

const RUNNER_MODULE = /^(?:bun:test|node:test|vitest|mocha|@jest\/globals|@playwright\/test)$/;
const IMPORT = /^[ \t]*import\s+([^;"'`]*?)\s*from\s*["']([^"'\n]+)["']/gm;
/** Characters of a value after its name in which `.extend(` or `require(` is looked for. */
const VALUE_CHARS = 200;
/** Most characters of a pattern `{ a, b: [c] }` that is looked through for a name. */
const PATTERN_CHARS = 1_000;

/** The origin of a name that nothing around the call declares. */
function moduleOrigin(text: string, name: string): Origin {
  const word = new RegExp(`(?<![\\w$.])${name}(?![\\w$]|\\s+as\\b)`);
  const from = [...text.matchAll(IMPORT)].find((m) => word.test(m[1] as string))?.[2];
  return from === undefined || RUNNER_MODULE.test(from) ? "runner" : "import";
}

/** A name that may be declared: where its statement and the name itself start. */
interface Declared {
  name: string;
  statement: number;
  at: number;
}

const STATEMENT = String.raw`(?<![\w$.])(?:(?:export|default|declare|async|abstract)\s+)*`;
const DECLARED_NAME = new RegExp(
  `${STATEMENT}(?:function\\s*\\*?\\s*|class\\s+|(?:const|let|var)\\s+(?:[\\w$]+(?:\\s*:[^=,;()]*)?\\s*,\\s*)*)(${RUNNER}|${HOOK_NAME})(?![\\w$])`,
  "g",
);
const DECLARED_PATTERN = new RegExp(`${STATEMENT}(?:const|let|var)\\s*(?=[{[])`, "g");
const PATTERN_NAME = new RegExp(
  `(?<=[{[,:]\\s*|\\.\\.\\.)(?:${RUNNER}|${HOOK_NAME})(?=\\s*[,=}\\]])`,
  "g",
);

/** Declarations of a runner's name, by text only: also in a comment (`// let it crash`). */
function declarations(text: string): Declared[] {
  const out: Declared[] = [];
  for (const m of text.matchAll(DECLARED_NAME)) {
    const name = m[1] as string;
    out.push({ name, statement: m.index, at: m.index + m[0].length - name.length });
  }
  for (const m of text.matchAll(DECLARED_PATTERN)) {
    const open = m.index + m[0].length;
    const near = text.slice(open, open + PATTERN_CHARS);
    const pattern = near.slice(0, Math.max(0, closeOf(near, 0, false)));
    for (const n of pattern.matchAll(PATTERN_NAME))
      out.push({ name: n[0], statement: m.index, at: open + n.index });
  }
  return out;
}

/** A declaration that the server's ranges confirm, and the part of the file where it holds. */
interface Scope {
  name: string;
  from: number;
  to: number;
  origin: Origin;
}

function scopeOf(
  text: string,
  { name, statement, at }: Declared,
  ranges: readonly SourceRange[],
  offset: (p: SourceRange["start"]) => number,
): Scope | undefined {
  const own = ranges[0];
  // In a comment, a string or JSX text the name is no range of its own.
  if (!own || offset(own.start) !== at || offset(own.end) !== at + name.length) return undefined;
  // The statement itself, then the list of statements when it is the first one there: a plain
  // block has no range of its own.
  const started = ranges.filter((r) => offset(r.start) === statement);
  const list = started.find((r, i) => {
    const inner = started[i - 1];
    return inner && /[^\s;]/.test(text.slice(offset(inner.end), offset(r.end)));
  });
  const around = list ?? ranges.find((r) => offset(r.start) < statement);
  const value = text.slice(at, at + VALUE_CHARS).split(";")[0] as string;
  const required = /require\(\s*["']([^"'\n]+)["']/.exec(value)?.[1];
  const runner = /\.extend\b/.test(value) || (required && RUNNER_MODULE.test(required));
  return {
    name,
    from: around ? offset(around.start) : 0,
    to: around ? offset(around.end) : text.length,
    origin: runner ? "runner" : "local",
  };
}

const FUNCTION_HEAD =
  /(?:(?:export|default|declare|async)(?![\w$])\s*)*(?:function\s*\*?\s*[\w$]*\s*)?/y;
/** A method up to its parameters, also `constructor` and `catch (e) {`; no other statement. */
const METHOD_HEAD =
  /(?:(?:public|private|protected|static|override|async|get|set)\s+)*\*?\s*(?!(?:if|for|while|switch|with)(?![\w$]))(?:#?[\w$]+|\[[^\]\n]*\]|"[^"\n]*"|'[^'\n]*')\s*/y;
const ONE_PARAMETER = /[\w$]+(?=\s*=>)/y;

/** The parameters after a head that `head` matches at `from`, in the text before `to`. */
function parametersAfter(head: RegExp, text: string, from: number, to: number) {
  head.lastIndex = from;
  const found = head.exec(text);
  if (!found) return undefined;
  let i = from + found[0].length;
  if (text[i] === "<") {
    const end = closeOf(text, i, true);
    if (end < 0) return undefined;
    i = skipSpace(text, end);
  }
  if (text[i] !== "(") return undefined;
  const end = closeOf(text, i, false);
  if (end < 0 || end >= to) return undefined;
  const after = skipSpace(text, end);
  return after < to && /^(?:=>|[:{])/.test(text.slice(after, after + 2))
    ? text.slice(i + 1, end - 1)
    : undefined;
}

/** The parameters of the function or method written from `from` to `to`; undefined when none is. */
function parametersOf(text: string, from: number, to: number): string | undefined {
  const own = functionParameters(text, from, to);
  // Only what ends with a body: a call around many tests would be read to its end.
  return own === undefined && text[to - 1] === "}"
    ? parametersAfter(METHOD_HEAD, text, from, to)
    : own;
}

function functionParameters(text: string, from: number, to: number): string | undefined {
  FUNCTION_HEAD.lastIndex = from;
  ONE_PARAMETER.lastIndex = from + (FUNCTION_HEAD.exec(text)?.[0].length ?? 0);
  return ONE_PARAMETER.exec(text)?.[0] ?? parametersAfter(FUNCTION_HEAD, text, from, to);
}

/** True when a parameter list binds `name`: not as the key or the type of another name. */
const binds = (parameters: string, name: string) =>
  new RegExp(`(?:^|[,{[:]|\\.\\.\\.)\\s*${name}\\s*(?:[,:=?}\\]]|$)`).test(parameters);

/** Whether a call with a runner's name is a test, from its arguments and the name's origin. */
function isTest({ first, rest }: Args, modified: boolean, origin: Origin, testFile: boolean) {
  if (NO_TITLE.test(first) || functionParameters(first, 0, first.length) !== undefined)
    return false;
  const literal = QUOTE.test(first);
  // `test.skip(isMobile, "reason")` inside a test; a call of a helper with two strings.
  if (rest === "" ? !literal : QUOTE.test(rest)) return false;
  if (origin === "runner") return true;
  if (origin === "import" && testFile) return rest !== "" || modified;
  return literal && WRITTEN_FUNCTION.test(rest);
}

/** A name that is a hook only when it is a runner's own: `before(a, b)` is an ordinary call. */
const COMMON_HOOK = /^(?:before|after)$/;

/** Whether a call with a hook's name is one, from its arguments and the name's origin. */
function isHook({ first, rest }: Args, shown: string, origin: Origin, testFile: boolean) {
  // A signature in an interface: `beforeEach(run: Run)`.
  if (/^[\w$]+\s*\??\s*:/.test(first)) return false;
  const written = WRITTEN_FUNCTION.test(first + rest);
  if (COMMON_HOOK.test(shown))
    return origin === "runner" && (written || (rest === "" && /^[\w$.]+$/.test(first)));
  return origin === "runner" || (origin === "import" && testFile) || written;
}

/** The shown callee of a call: without white space, comments, and the table of a maker. */
function shownCallee(callee: string): string | undefined {
  if (HOOK_CALLEE.test(callee) || PLAIN_CALLEE.test(callee)) return callee.replace(/\s+/g, "");
  // `test.each(rows)` itself is a call too; the test call is the one on its result.
  return /[)`]$/.test(callee) ? MADE_CALLEE.exec(callee)?.[0].replace(/\s+/g, "") : undefined;
}

/** The origin of `name` at `from`: of the nearest declaration around it. */
function originAt(
  name: string,
  from: number,
  /** Parameters of each function around it. */
  parameters: readonly string[],
  scopes: readonly Scope[],
): Origin | undefined {
  if (parameters.some((p) => binds(p, name))) return "local";
  return scopes
    .filter((s) => s.name === name && s.from <= from && from < s.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0]?.origin;
}

function readTestCalls(
  lines: readonly string[],
  places: readonly SourcePlace[],
  testFile: boolean,
): OutlineTestCall[] {
  const starts = lineStarts(lines);
  const text = lines.join("\n");
  const offset = (p: SourcePlace["at"]) => (starts[p.line] ?? 0) + p.character;
  const rangesOf = new Map(places.map((p) => [offset(p.at), p.ranges ?? []]));
  const scopes = declarations(text).flatMap(
    (d) => scopeOf(text, d, rangesOf.get(d.at) ?? [], offset) ?? [],
  );
  const origins = new Map<string, Origin>();
  // Each range once: 1,000 tests stand in the same few.
  const known = new Map<string, string>();
  const parametersIn = (r: SourceRange) => {
    const [from, to] = [offset(r.start), offset(r.end)];
    const key = `${from}-${to}`;
    let own = known.get(key);
    if (own === undefined) known.set(key, (own = parametersOf(text, from, to) ?? ""));
    return own;
  };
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
      const parameters = ranges.filter((r) => offset(r.start) < from).map(parametersIn);
      let origin = originAt(name, from, parameters, scopes) ?? origins.get(name);
      if (!origin) origins.set(name, (origin = moduleOrigin(text, name)));
      if (origin === "import" && SHORT_NAME.test(name)) origin = "local";
      const place = { range: { start: at, end: range.end }, callee };
      if (HOOK_CALLEE.test(shown))
        return isHook(args, shown, origin, testFile)
          ? [{ kind: "hook", name: `${shown}()`, ...place }]
          : [];
      if (!isTest(args, shown !== name, origin, testFile)) return [];
      const kind = GROUP.test(shown) ? "group" : STEP.test(shown) ? "step" : "test";
      return [{ kind, name: `${shown}(${shownTitle(args.first)})`, ...place }];
    }
    return [];
  });
}

/** The possible calls and, in a file with one, the names that may be declared in it. */
function findPlaces(lines: readonly string[]): SourcePosition[] {
  const calls = placesOf(lines, PLACE);
  if (calls.length === 0) return [];
  const starts = lineStarts(lines);
  const declared = declarations(lines.join("\n")).map(({ at }) => {
    const line = starts.findLastIndex((s) => s <= at);
    return { line, character: at - (starts[line] as number) };
  });
  // The calls stay in source order; a function `test(…)` is found both ways.
  const known = new Set(calls.map((p) => `${p.line}:${p.character}`));
  return [...calls, ...declared.filter((p) => !known.has(`${p.line}:${p.character}`))];
}

/** See `LanguageProvider.outlineTestCalls`. */
export const tsOutlineTestCalls = {
  find: findPlaces,
  read: readTestCalls,
};

const CALLBACK = new RegExp(`^(?:(?:${RUNNER})${MODIFIERS}\\(|(?:${HOOK})\\(\\) callback$)`);

/** See `LanguageProvider.testCallback`: the servers name one `it("adds an item") callback`. */
export const tsTestCallback = (sym: OutlineSymbol): string | undefined =>
  CALLBACK.test(sym.name) ? sym.name.replace(/ callback$/, "") : undefined;
