# Tasks

Tests of the server's behaviour run on both engines.

## 1. Failing tests first

- [x] 1.1 Fixtures and tests for each scenario of the three spec files: regex with a backtick, JSX text with a backtick and an apostrophe, `export` on its own line, two exports on one line, a list with a comment that holds `,` and `}`, `def --no-body` with `/[(]/`, a function value with `/['"]/`, an interface head with `"{"`, `impl` of a member below JSX text. Verify: they fail for the reason in the spec, on both engines.
- [x] 1.2 A test that compares the export statements of `src/` with the TypeScript 6 parser. Verify: it runs on both engines; it is the guard for section 2.

## 2. Exports from ranges

- [x] 2.1 `tools/ranges.ts`: the range request and its helpers, moved out of `test-calls.ts`. Verify: the outline tests pass with no golden change.
- [x] 2.2 Provider hook in two steps: candidates from the text, then export data from the statement texts; the rule of design.md. Verify: unit tests with the chains of both engines, among them the first statement of a file.
- [x] 2.3 `outline.ts` (tools) sends one request per file with candidates, only when there are some; the note when there is no answer. Verify: tests of 1.1 and 1.2; a fake server without ranges gives the note and not `no exports`.
- [x] 2.4 Delete `codeLineStarts` and the line search for the end of a statement. Verify: `bun run verify`.

## 3. One scanner

- [x] 3.1 `providers/ts/scan.ts`: skip a string, template, comment or regex literal at a place. Verify: unit tests per form, with division next to regex.
- [x] 3.2 Function values, signatures and interface heads use it; the three old loops are deleted. Verify: tests of 1.1 and the current unit tests of `signature` and `interface-head`.

## 4. Object literal around a member

- [x] 4.1 `definition.ts` asks the ranges of member targets in one request per file; `implementations.ts` gets the literal's place; `enclosingBrace` is deleted. Verify: `impl` tests of 1.1; without an answer the target stays in the list.
- [x] 4.2 The members of a type literal in an interface's head are left out where outline nodes are built (`tools/outline.ts`), by position; `hover` uses that. Verify: the interface scenario of 1.1 on both engines.

## 5. Release and check

- [x] 5.1 Lines in the CHANGELOG section `0.15.0`. Verify: review.
- [x] 5.2 Time of `outline` and `def` in this repo before and after, both engines. Verify: numbers in the pull request, at most 10 ms more per file; `bun run verify` is green.
