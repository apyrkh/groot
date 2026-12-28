# Design

## Context

See proposal.md for the why. Until now a test entry came from the server's symbol name (`it("x") callback`), and groot repaired what the server cut or left out. Only tables and conditions (`test.each`) came from the text and `textDocument/selectionRange`, as exports do since `source-scanner`.

## Goals / Non-Goals

**Goals:** the entries equal the test calls that the TypeScript parser finds, on both engines; source files get no noise.

**Non-Goals:** tests that reach a function through another function (a candidate, needs a spike).

## Probe

1,090 test files of the usage projects, 13,669 test calls and hooks by the TypeScript 6 parser. Same numbers on `tsgo` and typescript-language-server:

| | 0.14.0 | ranges for every call |
|---|---|---|
| missing | 491 | 0 |
| extra | 0 | 0 |

The review counted again with another script, over 3,630 files: 13,674 calls and 2 hooks (`test.before`), none missing, none extra.

224 other source files with a word like `test (` or `context(`: the 5 entries are 5 real hooks in test helpers. 183 `.d.ts` files: none.

## Decisions

1. **Every test call by the way of `test.each`.** The provider finds places by text (`find`), the server gives the ranges in the same request as for exports, and the provider decides (`read`), as for exports. The callee must be a range of its own that starts at the place, so text in a string, a comment or JSX is never a test.
2. **The entry replaces the callback's symbols.** Everything inside the call without a real name (`wrap() callback`, `<function>`) gives its place to what it holds.
3. **Tests in a callback that the outline leaves out are lifted** to its place.
4. **Whose name is it?** `test`, `it` and `context` are also names of helpers and parameters. The origin of the name decides:
   - a global, an import from a known runner, `const test = base.extend(…)`: a runner, so a title is enough;
   - an import from another module in a test file (Playwright fixtures): a title and something more, a second argument or a modifier;
   - declared in the file, a parameter, or imported from another module in a source file: only with a literal title and a function written in the call.
   Parameters are read from the functions and methods around the call (the server's ranges). A declaration is found by text and confirmed by the server's ranges in the same request: they show that it is code and where it holds. Imports are read from the text.
   `xit`, `fit`, `xtest`, `xdescribe` and `fdescribe` are globals, so an import from another module is a helper in test files too. `before` and `after` are ordinary words: they need the runner's own name, and a function or one name as the argument.
5. **Not a test in any case:** no title, or a title that is a function, an object, an array or a number; a second argument that is a string (`test.skip(isMobile, "reason")`, `context("c-1", "home")`).
6. **The server's names are still read in one place.** `refs` and `brief` name the function around a use from the symbols alone. They must know that `it("x") callback` is a test callback, or a helper function in a test would lose its name. This is a yes or no now; the code that repaired titles is deleted.
7. **`refs --tests`** takes the references of `refs`, keeps those in test files and in test calls of other files, and asks one range request per file of the page. The page is counted in uses, as in `refs`, so a long list asks only the files that it shows.
8. **A use right in a `describe` is outside every test**, with the function around it: `make 12:10` tells the agent to ask `groot refs make --tests` next. The nearest title is enough for a test; the path of `describe` titles is left out. A hook has no title, so it names its group.
9. **`at` outside every symbol** prints the line itself, so the call was not useless. When the server gave no ranges, it says that tests may be missing.
10. **A test in a loop** names the test or the named function around it in `at` and `grep`: `forEach() callback` says nothing.

## Decisions without the user

- A pending test without a body (`it("later")`) counts when `it` is a runner's name.
- `--tests` cannot be combined with `--snippets` or `--declaration`: its answer has another form.
- Five descriptions in the instructions block are shorter, so that `--tests` fits its 620 tokens: `--type`, `impl`, `grep`, `symbols`, and the fact about tests in `grep`.

## Risks / Trade-offs

- [A wrapper of a runner that the file declares, called with a named function, `test("x", check)`] → no entry. Counting it would list calls of data helpers.
- [1,000 tests in one `describe`: the ranges cost about 40 ms on tsgo and 140 ms on typescript-language-server] → accepted; a usual test file costs a few ms more.
- [The server gives no ranges] → the tests with a callback in place are listed by the server's name, and the note names the lines.
