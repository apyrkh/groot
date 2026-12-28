// `refs --tests`: the references of a symbol that are in tests, each with the test around it.
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import type { OutlineTestCall } from "../providers/types";
import { type Located, type Place, placeKey } from "./common";
import { enclosingNames, holdsPos, testCallsOf } from "./enclosing";
import { displayPath } from "./format/shared";
import { formatTestReferences, type TestUse } from "./format/test-references";
import { type RefSearch, sortPlaces } from "./ref-search";
import { isTestFile } from "./test-calls";

/** The nearest test or hook around the place; a use right in a group is in no test. */
function testAround(calls: readonly OutlineTestCall[], p: Place): TestUse["test"] {
  const pos = { line: p.line - 1, character: p.column - 1 };
  // In source order the last one that holds the place is the innermost.
  const around = calls.filter((c) => c.kind !== "step" && holdsPos(c.range, pos));
  const own = around.at(-1);
  if (!own || own.kind === "group") return undefined;
  const group = around.at(-2);
  return {
    // A hook has no title of its own.
    name: own.kind === "hook" && group ? `${own.name} in ${group.name}` : own.name,
    startLine: own.range.start.line + 1,
    endLine: own.range.end.line + 1,
  };
}

/** Text of the answer; `notes` are those of the reference search. */
export async function testReferences(
  ctx: ToolContext,
  found: Located,
  search: RefSearch,
  { limit, offset }: { limit: number; offset: number },
  notes: readonly string[],
): Promise<string> {
  const { handle } = found.server;
  const { provider } = handle;
  const texts = new Map<string, string>();
  const byFile = new Map<string, Place[]>();
  for (const p of search.places) {
    const list = byFile.get(p.path);
    if (list) list.push(p);
    else byFile.set(p.path, [p]);
  }
  const onlyImport: string[] = [];
  /** Uses without imports: in test files, and in other files that may hold a test call. */
  const inTestFiles: Place[] = [];
  const inOthers: Place[] = [];
  for (const [path, places] of byFile) {
    const text = (await ctx.readText(path)) ?? "";
    texts.set(path, text);
    const lines = splitLines(text);
    const own = places.filter((p) => !provider.importLine?.(lines, p.line - 1));
    if (isTestFile(provider, handle.root, path)) {
      inTestFiles.push(...own);
      if (own.length === 0) onlyImport.push(path);
    } else if (provider.outlineTestCalls?.find(lines).length) inOthers.push(...own);
  }
  // A suite that test files share stands in a file of another name.
  const others = new Set(inOthers.map((p) => p.path));
  const calls = await testCallsOf(ctx, handle, others);
  const uses: (Place & TestUse)[] = sortPlaces([
    ...inTestFiles,
    ...inOthers.filter((p) => testAround(calls.get(p.path) ?? [], p)),
  ]);
  const page = uses.slice(offset, offset + limit);
  const pageFiles = new Set(page.map((u) => u.path).filter((path) => !calls.has(path)));
  for (const [path, own] of await testCallsOf(ctx, handle, pageFiles)) calls.set(path, own);
  for (const u of page) {
    const own = calls.get(u.path);
    const test = testAround(own ?? [], u);
    if (test) u.test = test;
    if (!own) u.unread = true;
  }
  const outside = page.filter((u) => !u.test);
  const names = await enclosingNames(ctx, handle, outside, texts);
  for (const u of outside) {
    const name = names.get(placeKey(u));
    if (name !== undefined) u.name = name;
  }
  const base = ctx.base(handle.root);
  const unread = [...others, ...pageFiles]
    .filter((path) => !calls.has(path))
    .map((path) => displayPath(base, path));
  return formatTestReferences({
    root: base,
    symbol: found.symbol,
    uses,
    refs: search.places.length,
    onlyImport,
    limit,
    offset,
    notes: [
      ...(unread.length > 0
        ? [`(tests not read in ${unread.join(", ")}: the language server gave no ranges for them)`]
        : []),
      ...notes,
    ],
  });
}
