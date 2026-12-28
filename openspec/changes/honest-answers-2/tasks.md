# Tasks

Start after `safe-writes` is merged; rebase first. Tests use the one-shot core or the built command. Tests of the server's behaviour run on both engines.

## 1. Failing tests first

- [x] 1.1 Fixture with 4 packages (default export, the five alias forms, a `paths` alias, `ns.default()`, an interface chain) and a plain JS one with `require`. Tests for each scenario of "Uses under another name", "Uses of a default export" and "Implementations through other types". Verify: they fail with missing uses.
- [x] 1.2 Tests for the notes: 106 packages with `brief` and `impl`, the scan limit, a file without read permission (skipped for root), a `definition` and a worktree request that fail (fake server), a lookup while the server is loading (fake server). Verify: they fail with no note.
- [x] 1.3 Tests for the engine switch: a mixed repo with `refs`, `def`, `brief`, `rename`; a fake engine that switches during a request, after an answer, and in the write phase. Verify: the first two fail, the third passes.
- [x] 1.4 Tests for build folders, the root outside git and UTF-16 (`refs`, `grep`). Verify: they fail.
- [x] 1.5 Tests that must pass before and after: `rename` of each symbol of 1.1 gives the same edit; a tsgo server that never answers the readiness pull gives an answer with no note. Verify: green on the old code.

## 2. One record for what is missing

- [x] 2.1 `dependents.ts` and `ref-search.ts` return one record; failed `definition` and worktree requests are in it. Verify: unit tests of 1.2 for the record.
- [x] 2.2 `notes.ts`: one function prints it in the order of the spec; `references.ts`, `symbol-brief.ts`, `definition.ts` and the dry run of `rename.ts` and `move-file.ts` use it, their own lists are removed. Verify: tests of 1.2; the goldens of answers without a gap do not change.
- [x] 2.3 `workspace-symbol.ts` and `symbolsNamed` in `shell.ts`: a server that is still loading makes the search "cut", with its reason in the error. Verify: the lookup test of 1.2.

## 3. Uses under another name

- [x] 3.1 Provider hook: the exported name of a place, or "default export" (ES lists, `export default`, `module.exports =`, `exports.x =`). Verify: unit tests per form, also over several lines and with a comment in the list.
- [x] 3.2 Provider hook: the texts that can name a module (package name, file or folder name, `paths` keys). Verify: unit tests.
- [x] 3.3 `dependents.ts` takes several names and modules, and says when every project is loaded; `ref-search.ts` repeats load and ask until nothing new comes, reading files in batches. Verify: `refs` and `brief` tests of 1.1; a test that a repo with one project sends no extra request.
- [x] 3.4 The `.default` line of decision 3: dropped, the gap was a mistake of the probe. Verify: a test that both engines return `ns.default` and `import()` uses.
- [x] 3.5 `definition.ts`: `impl` uses the same step and adds the names of the types it found. Verify: `impl` tests of 1.1.

- [x] 3.6 `move-file.ts`: the module search of decision 2 for importers. Verify: `mv` by a `paths` key, a package name and a folder, on both engines.

## 4. Engine switch

- [x] 4.1 The server handle counts switches; `ToolCore.run` runs the tool once more by decision 9. Verify: tests of 1.3; a tool that made folders removed them before the repeat.

## 5. Files that count

- [x] 5.1 `owners.ts`: source, output or unknown; `outDir` and `declarationDir` are excluded by default as in TypeScript. Verify: unit tests with and without `include`, with `.d.ts` files in `dist`.
- [x] 5.2 The tree scan walks build folders in a git tree and keeps the source files; name search, stale files, `rename`, `mv` and `grep` ask this one rule. Verify: build folder tests of 1.4; a repo with a committed `dist` keeps its goldens.
- [x] 5.3 The note for unknown files, in the core for `refs`, `brief`, `impl`, `rename`, in the shell for `def`, `hover` and "no symbol". Verify: tests of 1.4.
- [x] 5.4 `node.ts`: decode UTF-16 by its byte order mark. Verify: UTF-16 tests of 1.4 on Node and Bun, `rename` still refuses the file.
- [x] 5.5 `grep`: a note for files and folders that could not be read. Verify: the permission test of 1.2, golden.
- [x] 5.6 `findRoot` in `shell.ts` by decision 10, and its note. Verify: root tests of 1.4, also with a `package.json` in the home folder.

## 6. Readiness

- [x] 6.1 `server-readiness.ts`: the comment says why a pull at its cap counts as answered. No change of behaviour. Verify: the test of 1.5.

## 7. Release and check

- [x] 7.1 Lines in the CHANGELOG section `0.15.0`. Verify: review.
- [x] 7.2 `docs/project-context.md`: D12 item 3 is `honest-answers-2` and `source-scanner`. Verify: review.
- [x] 7.3 Run the probes of design.md again with the built command, on both engines, and compare the time of `refs`, `def` and `brief` in this repo with 0.14.0. Verify: numbers in the pull request; `bun run verify` is green.

## 8. Found in the review

- [x] 8.1 `other-names.ts`: the folder of a package, `imports`, `baseUrl`, `exports.default`, several exports in one assignment, a namespace that is exported again; not a path into another package. Verify: unit tests, tests on both engines.
- [x] 8.2 `definition.ts`: open the file that `impl` asks from; send requests in batches. Verify: a use in a file that was not open.
- [x] 8.3 `dependents.ts`: a later step has all free places when every file is isolated; `.vue` files of a source folder named `build` are counted. Verify: unit test, refs and rename with a `.vue` file.
- [x] 8.4 `workspace-root.ts`: a workspace is the root only for its own packages. Verify: unit tests.
- [x] 8.5 A name with a file argument while the server is loading: a list or the "yet" error. Verify: the lookup test of 1.2.
- [x] 8.6 `mv`: lines of `package.json` and tsconfig files that name the moved file. Verify: golden on both engines.
