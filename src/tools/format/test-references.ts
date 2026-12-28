import { displayPath, forSymbol, joinLines, type PathBase } from "./shared";

/** A use of the symbol in a test file, or in a test of another file. */
export interface TestUse {
  /** Absolute path. */
  path: string;
  /** 1-based. */
  line: number;
  column: number;
  /** The nearest test or test hook around it, with its 1-based lines; undefined outside every one. */
  test?: { name: string; startLine: number; endLine: number };
  /** The tests of the file could not be read, so `test` is missing. */
  unread?: boolean;
  /** Outside every test: the enclosing function, when known. */
  name?: string;
}

export interface TestReferencesInput {
  root: PathBase;
  symbol: string;
  /** All uses, sorted by path then position; only those of the page need their test. */
  uses: readonly TestUse[];
  /** References of the symbol in every file, imports too. */
  refs: number;
  /** Absolute paths of the test files that import the symbol and do not use it. */
  onlyImport?: readonly string[];
  limit: number;
  offset: number;
  notes?: readonly string[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Files named at most that only import the symbol. */
const ONLY_IMPORT_MAX = 5;

/** What the list leaves out: it is no answer to "which tests cover this". */
const DIRECT_ONLY =
  "(direct uses only: a test that reaches it through another function is not listed)";

/** Places of uses as in `refs`: runs of positions with the same enclosing function. */
function positions(uses: readonly TestUse[]): string {
  const runs: string[] = [];
  let run: string | undefined;
  for (const [i, u] of uses.entries()) {
    const pos = `${u.line}:${u.column}`;
    if (i > 0 && u.name === run) runs[runs.length - 1] += ` ${pos}`;
    else runs.push(u.name ? `${u.name} ${pos}` : pos);
    run = u.name;
  }
  return runs.join(" · ");
}

function fileLines(uses: readonly TestUse[]): string[] {
  const tests = uses.flatMap(({ test: t }) =>
    t ? `  ${t.startLine}-${t.endLine}  ${t.name}` : [],
  );
  const outside = uses.filter((u) => !u.test);
  return [
    // Several uses in one test are one line.
    ...new Set(tests),
    ...(outside.length > 0
      ? [`  ${outside[0]?.unread ? "tests not read" : "outside every test"}: ${positions(outside)}`]
      : []),
  ];
}

/** `refs --tests`: the tests that use the symbol directly, under their file. */
export function formatTestReferences(input: TestReferencesInput): string {
  const { root, symbol, uses, refs, limit, offset } = input;
  const head = symbol === "" ? "" : `${symbol}: `;
  const page = uses.slice(offset, offset + limit);
  const whole = page.length === uses.length;
  const out: string[] = [];
  if (refs === 0) out.push(`no references found ${forSymbol(symbol)}`.trimEnd());
  else if (uses.length === 0)
    out.push(`${head}no test uses it directly (${plural(refs, "ref")} in all)`);
  else if (page.length === 0)
    out.push(
      `${head}${plural(uses.length, "use")} in tests, --offset ${offset} is past the end (use --offset 0)`,
    );
  else {
    const files = new Map<string, TestUse[]>();
    for (const u of page) files.set(u.path, [...(files.get(u.path) ?? []), u]);
    const count = `${plural(uses.length, "use")} in ${plural(new Set(uses.map((u) => u.path)).size, "test file")}`;
    if (whole && !page.some((u) => u.test || u.unread))
      out.push(`${head}no test uses it directly; ${count}`);
    else
      out.push(`${head}${count}${whole ? "" : ` (showing ${offset + 1}-${offset + page.length})`}`);
    for (const [path, list] of files) out.push(displayPath(root, path), ...fileLines(list));
    const left = uses.length - offset - page.length;
    if (left > 0) out.push(`+${left} more → --offset ${offset + page.length}`);
  }
  const { onlyImport = [] } = input;
  // On the last page: these files come after every use.
  if (onlyImport.length > 0 && offset + page.length >= uses.length) {
    const more = onlyImport.length - ONLY_IMPORT_MAX;
    const shown = onlyImport.slice(0, ONLY_IMPORT_MAX).map((p) => displayPath(root, p));
    out.push(`only imported in ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}`);
  }
  if (refs > 0) out.push(DIRECT_ONLY);
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
