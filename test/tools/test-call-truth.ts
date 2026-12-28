// The test calls of a file by the TypeScript 6 parser, in the form of the outline's entries:
// `<start>-<end>  <name>`. Written apart from the provider's rules, so that the two can differ.
import * as ts from "typescript-6";
import { type OutlineData, TEST_LABEL } from "../../src/tools/outline";

const SHORT = new Set(["xdescribe", "fdescribe", "xit", "fit", "xtest"]);
const RUNNERS = new Set(["describe", "it", "test", "suite", "context", "bench", ...SHORT]);
const MODIFIERS = new Set(
  "only skip todo concurrent sequential fails failing fixme serial describe step".split(" "),
);
const MAKERS = new Set("each for skipIf runIf todoIf if".split(" "));
const HOOKS = new Set(["beforeAll", "beforeEach", "afterAll", "afterEach", "before", "after"]);
const RUNNER_MODULE = /^(?:bun:test|node:test|vitest|mocha|@jest\/globals|@playwright\/test)$/;

/** Name parts of a callee without its tables: `it.only.each` for `it.only.each(rows)`. */
function calleeParts(e: ts.Expression, made = false): string[] | undefined {
  if (ts.isIdentifier(e)) return RUNNERS.has(e.text) ? [e.text] : undefined;
  if (ts.isPropertyAccessExpression(e)) {
    const left = calleeParts(e.expression, made);
    const known = MODIFIERS.has(e.name.text) || (made && MAKERS.has(e.name.text));
    return left && known ? [...left, e.name.text] : undefined;
  }
  // A call or a tagged template that makes the test function.
  const maker = ts.isCallExpression(e) ? e.expression : ts.isTaggedTemplateExpression(e) && e.tag;
  if (!maker || !ts.isPropertyAccessExpression(maker) || !MAKERS.has(maker.name.text))
    return undefined;
  const parts = calleeParts(maker, true);
  // The entry's name ends at the first maker.
  return parts?.slice(0, parts.findIndex((p) => MAKERS.has(p)) + 1);
}

type Origin = "global" | "runner" | "import" | "local";

function bindsName(n: ts.Node | undefined, name: string): boolean {
  if (!n) return false;
  if (ts.isIdentifier(n)) return n.text === name;
  if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n))
    return n.elements.some((e) => ts.isBindingElement(e) && bindsName(e.name, name));
  return false;
}

function declaredBy(s: ts.Node, name: string): Origin | undefined {
  if (ts.isVariableStatement(s) || ts.isVariableDeclarationList(s)) {
    const list = ts.isVariableStatement(s) ? s.declarationList : s;
    const d = list.declarations.find((x) => bindsName(x.name, name));
    if (!d) return undefined;
    return /\.extend\b|require\(["'](?:node:test|vitest|bun:test)/.test(
      d.initializer?.getText() ?? "",
    )
      ? "runner"
      : "local";
  }
  if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && bindsName(s.name, name))
    return "local";
  if (!ts.isImportDeclaration(s) || !s.importClause) return undefined;
  const { name: whole, namedBindings: b } = s.importClause;
  const names = b ? (ts.isNamedImports(b) ? b.elements.map((e) => e.name) : [b.name]) : [];
  if (![whole, ...names].some((x) => bindsName(x, name))) return undefined;
  return RUNNER_MODULE.test((s.moduleSpecifier as ts.StringLiteral).text) ? "runner" : "import";
}

/** Where the name of a call comes from, by the scopes around it. */
function originOf(at: ts.Node, name: string): Origin {
  for (let n: ts.Node | undefined = at.parent; n; n = n.parent) {
    if (ts.isFunctionLike(n) && n.parameters.some((p) => bindsName(p.name, name))) return "local";
    if (ts.isCatchClause(n) && bindsName(n.variableDeclaration?.name, name)) return "local";
    if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n)) {
      const found = n.initializer && declaredBy(n.initializer, name);
      if (found) return found;
    }
    if (ts.isSourceFile(n) || ts.isBlock(n) || ts.isModuleBlock(n))
      for (const s of n.statements) {
        const found = declaredBy(s, name);
        if (found) return found;
      }
  }
  return "global";
}

const isFunction = (n: ts.Node) => ts.isArrowFunction(n) || ts.isFunctionExpression(n);
function holdsFunction(n: ts.Node): boolean {
  return isFunction(n) || (ts.forEachChild(n, holdsFunction) ?? false);
}

function startsWithText(n: ts.Expression): boolean {
  if (ts.isBinaryExpression(n)) return startsWithText(n.left);
  if (ts.isPropertyAccessExpression(n)) return startsWithText(n.expression);
  if (ts.isCallExpression(n)) return startsWithText(n.expression);
  return ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);
}

function isTest(c: ts.CallExpression, parts: readonly string[], testFile: boolean): boolean {
  const [title, second, ...more] = c.arguments;
  if (!title || isFunction(title) || ts.isSpreadElement(title)) return false;
  if (ts.isObjectLiteralExpression(title) || ts.isArrayLiteralExpression(title)) return false;
  if (ts.isNumericLiteral(title)) return false;
  const text = startsWithText(title);
  // `test.skip(isMobile, "reason")` inside a test, `context("c-1", "@home")` of a local helper.
  if (second ? startsWithText(second) : !text) return false;
  const origin = originOf(c, parts[0] as string);
  if (origin === "global" || origin === "runner") return true;
  if (origin === "import" && testFile && !SHORT.has(parts[0] as string))
    return second !== undefined || parts.length > 1;
  return text && second !== undefined && [second, ...more].some(holdsFunction);
}

/** `beforeEach()`, `test.beforeEach()`; undefined when the call is no hook. */
function hookName(c: ts.CallExpression, testFile: boolean): string | undefined {
  const e = c.expression;
  const member = ts.isPropertyAccessExpression(e) ? e : undefined;
  const root = member ? member.expression : e;
  const hook = member ? member.name.text : ts.isIdentifier(e) ? e.text : "";
  if (!ts.isIdentifier(root) || !HOOKS.has(hook) || c.arguments.length === 0) return undefined;
  if (member && root.text !== "test" && root.text !== "it") return undefined;
  const origin = originOf(c, root.text);
  const known = origin === "global" || origin === "runner";
  const written = c.arguments.some(holdsFunction);
  const [first, second] = c.arguments;
  // Ordinary words: `before(a, b)` compares two values.
  const common = !member && (hook === "before" || hook === "after");
  const named =
    !second && first && (ts.isIdentifier(first) || ts.isPropertyAccessExpression(first));
  const counts = common
    ? known && (written || named)
    : known || (origin === "import" && testFile) || written;
  return counts ? `${member ? `${root.text}.` : ""}${hook}()` : undefined;
}

const TITLE_MAX = 300;
function shown(title: ts.Expression, sf: ts.SourceFile): string {
  const line = title.getText(sf).replace(/\s*\n\s*/g, " ");
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line;
}

export function parsedTests(file: string, text: string, testFile: boolean): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const line = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const out: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      let name: string | undefined;
      const parts = calleeParts(n.expression);
      if (parts && isTest(n, parts, testFile))
        name = `${parts.join(".")}(${shown(n.arguments[0] as ts.Expression, sf)})`;
      else name = hookName(n, testFile);
      if (name !== undefined) out.push(`${line(n.getStart(sf))}-${line(n.end)}  ${name}`);
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}

/** The test entries of an outline, in the same form. */
export const shownTests = (nodes: OutlineData["nodes"]): string[] =>
  nodes.flatMap((n) => [
    ...(n.label === TEST_LABEL ? [`${n.startLine}-${n.endLine}  ${n.name}`] : []),
    ...shownTests(n.children),
  ]);
