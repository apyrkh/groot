# Changelog

Release notes, newest first. Notes before 0.7.0 are in the version files in [docs/history](docs/history/README.md).

## 0.15.1

`rename`, `refs` and `mv` find uses in files that the project looks like it has, but that TypeScript does not load. The instructions block did not change.

- `rename`, `refs`, `mv` and `check` handle files in dot folders (`.storybook/preview.ts`) and dot files (`.eslintrc.ts`) that `tsconfig.json` does not load. TypeScript skips them unless `include` or `files` names them. Before, `rename` missed uses there and exited with 0.
- `rename` and `mv` are no longer refused for a file outside `include` that uses a `paths` key, when a file of the project imports it and the server resolves the key to the right file: it has the settings then.
- `rename`, `refs` and `mv` handle a file next to one of the same name that TypeScript loads in its place: `used.js` or `used.d.ts` next to `used.ts`. Before, `rename` missed uses there and exited with 0. When such a file imports through a `paths` key that the server cannot resolve there, `rename` and `mv` are refused, as for any file outside the project.
- `rename` and `mv` name the files that an import of the changed file can also mean and that stay as they are: `lib.js` and `lib.d.ts` next to `lib.ts`. When git keeps compiler output next to its sources, build again after the change.

## 0.15.0

Answers you can trust: `rename` and `mv` never leave a half-written tree, and an answer that may miss something says so.
Also new: every form of test is found, `groot refs <name> --tests` lists the tests that use a name, and writes are faster.

Safer `rename` and `mv`:
- One write at a time in a workspace: a second `rename` or `mv` waits up to 30 s for the first.
- Ctrl-C, SIGTERM or a closed terminal before the write: nothing is written. During the write: all files are written, and the answer says so. After SIGKILL, the next `rename` or `mv` removes the temp files and says that the tree may be mixed.
- A rename to a name that is already in use is refused when a place would change its meaning (`limit` → `max` where a parameter `max` exists). The error names the places.
- A write is refused when a source file or folder cannot be read. The error names it.
- `mv` is refused when another process changes an importer while the edit is computed. Before, the new path could land at a wrong place in that file.
- Files up to 8 MB are searched for the name (before: 1 MB). A larger file counts as a possible use.
- `mv` updates imports by package name, by a `paths` key and by folder (`../ui` for `ui/index.ts`), also in other packages. Before, it could leave them.
- `mv` lists what it does not update: relative paths in strings, such as `vi.mock("./math")`, `import("./main.tsx?page=1")` or, in the moved file, `new URL("./main.css", import.meta.url)`, and the lines of `package.json` and tsconfig files that name the moved file. A path that still leads to its file is not listed, and neither is the plain word of a file with a common name (`inbox.ts`).
- `rename` of a class writes the right side of a pair: `const { Crash: Boom } = await import("./lib")` and `{ Boom: Crash }` in an object literal. Before, the two names were swapped and the code did not compile. The same for `const mock: typeof lib = { Boom }`, which becomes `{ Crash }`.
- `rename` of a property is refused where a type still asks for the old name (`{ boom }: Pick<T, "boom">`). The error names the lines to change first.
- Where a rename keeps the old name (`{ Crash: Boom }`), the answer gives the command that goes on from there. Before, the place was wrong after the write.
- `groot mv src/x.ts src/sim/` moves the file into the folder.

Honest answers:
- `refs`, `brief` and `impl` find uses under another name in other packages: default exports, `export { a as b }`, an import that is exported again, `module.exports =`. `impl` also follows types in between (`class C implements Sub`, where `Sub extends Shape`).
- `refs`, `brief`, `impl`, `rename` and `mv` end with the same notes when something may be missing: projects not searched, the limit of 50,000 files, files that could not be read, a failed request, a server that is still loading. No note means that groot knows of nothing missing.
- `impl T` leaves out values whose type only contains `T`, such as `const all: T[] = []`.
- `brief` names the test around a call, and lists uses that are not calls (`items.filter(isOpen)`) as `other uses`.
- A wrong name gives the closest names: `no symbol named "creatScene"; closest: createScene`. None is run.
- Two symbols of one name in one file (two local `setup` functions, a static and an instance method) are listed. Before, groot took the first.
- A type and a value of one name (`const User` and `type User`) are one match, and `refs`, `brief`, `hover` and `impl` answer for both, each with its place.
- A repo that mixes TypeScript 6 and 7 configs works. Before, commands failed with "run the command again".
- Source in a folder named `build`, `dist` or `coverage` is searched and edited when git keeps it and a project config includes it. Build output stays out. A note counts other files there that hold the name.
- Without git, the root is the workspace (`workspaces` or `pnpm-workspace.yaml`) that holds the package. Without one, a note says when the folder is only a part of a project.
- UTF-16 files are read, and `grep` names files that it could not read.
- `outline` finds every export: after a regex or JSX text with a quote, with `export` on its own line, two statements on one line, a decorator on the same line, lists with comments, `export =`. When it cannot tell, it says so, and not `no exports`.
- An export inside `declare module "x" { … }` or a namespace is no longer listed as an export of the file.
- `def --no-body` no longer prints the body after a regex such as `re = /[(]/`. `outline` and `hover` leave out the members of a type literal in the head of an interface. `impl` of a method is right below a regex or JSX text.
- groot never starts `npm` and never uses the network. Before, the TypeScript server installed types in the background when a test file was in no loaded config, and the same `rename` could give 368 or 351 edits.
- `vtsls` now gets the settings of groot (the TypeScript to use, alias style of a rename, no install of types). Before, it got none.
- Tests in a config that `tsconfig.json` does not link (`tsconfig.test.json`), or in no config, get their real types. `refs`, `brief`, `impl` and `rename` find the names inside `expect(…).toEqual({ … })` and `test.each<…>` tables there, and `check` no longer says `Cannot find module 'bun:test'` when the types are installed.
- `check` in a TypeScript 7 project checks the files of such a test config. Before, it said `not checked`.
- `rename` also works when a test config owns more test files than groot can hold open. Before, it was refused.
- On `typescript-language-server`, a line names the test files that use `paths` or `baseUrl` of a test config: `(the language server did not load tsconfig.test.json, …; uses there may be missing)`. A real `rename` or `mv` that would miss uses there is refused.
- A real `rename` or `mv` never writes a plan that was made while groot switched from tsgo to `typescript-language-server`: it starts again on the new engine.

Tests:
- New: `groot refs <name> --tests` lists the tests that use a name directly, each with its title and range. Uses in helpers and files that only import the name are named apart.
- `outline`, `at` and `grep` know every test and hook, whatever its callback: wrapped (`test("x", wrap(() => {}))`), named (`test("x", check)`) or missing (`it.todo("x")`), also `xit`, `fit`, `xtest`, `xdescribe`, `fdescribe`, `test.failing`, `test.beforeEach(…)`, `before`, `after`, and tests inside `rows.forEach(…)`. Before, these were missing with no note.
- The range of a test is the whole call, also when its title is on a line of its own.
- A call without a title, or of your own helper with a runner's name (`const context = (id) => …`), is not listed as a test.

Faster:
- `rename` and `mv` with 300 files to change take about 0.4 s, not 2.5 s.
- `rename` of a name with 16,000 uses in one file takes a few seconds, not more than 30 s.
- `check` in a project over 5,000 files takes about 0.2 s, not 0.4 s.

Changed texts and options:
- `groot at` for a line outside every symbol prints `top level, outside every symbol` and the line, with exit code 0 (before: an error, exit code 1). A missing line or file is still an error.
- A path in another project gives the command to run there: `run it there: cd /work/other && groot rename a b src/x.ts:3`.
- The note for files that no server reads names one or two of them: `(also 1 text mention in src/App.vue, not checked)`.
- `mv` no longer prints `edits … not applied: the server also rewrote paths …`: these edits change nothing.
- `refs`, `def` and `brief` stop with `changed while the command ran` when another process moves the asked line. Before, they could answer for another symbol.
- While `typescript-language-server` is still loading, a name lookup lists its match (exit code 2) or says `no symbol named "x" yet`.
- When the language server fails, each later name of the same command gets the same error. The line `groot tries a new start in 10 s` is gone: groot never did.
- The note of an extra server that is late twice says `this command does not ask it again`.
- The errors of a request over 40 s, and of a `mv` with no import edits, no longer say to run the same command again.

Removed:
- `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` are no longer read. They had no effect on a command.

How to move (**breaking**):
- A `rename` or `mv` that worked may now be refused (exit code 1). Follow the error: use another name, fix the file it names, or make the edit by hand. `--dry-run` still shows the edits.
- A name that worked may now print a list (exit code 2), when one file has two symbols of that name. Run one of the listed commands.
- `rename` and `mv` stopped by a signal exit with 129 (SIGHUP), 130 (SIGINT) or 143 (SIGTERM).
- `groot at` outside every symbol exits with 0. A script that used exit code 1 for this reads the text now.
- Remove `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` from your settings.
- The instructions block changed: it now also says to run `groot refs <name>` and `groot refs <name> --tests` before you change or delete a function. Replace the copy in your `AGENTS.md` or `CLAUDE.md` with the output of `groot instructions`.
- `outline` of `.d.ts` files with `declare module` has fewer entries.

## 0.14.0

Table and conditional tests in the outline (D11 item 9), 2026-12-27.

Changed:
- `outline` lists `test.each`, `it.for`, `describe.each`, `test.skipIf`, `runIf`, `todoIf` and `if`, on both TS engines: `5-14  test.each("doubles $a")`. The range is the whole call with its table. Before, these tests were missing, or shown as `function <function>`.
- `at` and `grep` name these tests the same way.
- A test title is cut at 300 characters, not 100.
- When the language server gives no ranges for such a test, `outline` ends with a note that names the lines.
- The bundled TypeScript 7 server is 7.1.2 (before: 7.0.2). A project with its own TypeScript 7 still uses that one.

How to move: nothing to do.

## 0.13.0

Small `check`, `def` and `grep` fixes (D11 item 8), 2026-12-17.

Changed:
- `groot check` takes any number of files (before: at most 20), so a shell glob works.
- The `check` answer ends with `(files that import these were not checked: after a change of an export, run the project's type check)`. The instructions line says `errors and warnings after an edit, not of importers`.
- Below TypeScript 7, `check` waits once per batch, not once per file: 20 files take about 2 s, not 11 s.
- `def --no-body` prints ` (lines a-b)` and the whole signature (at most 10 lines), not only the first line.
- `grep`: a hit in a one-line top-level statement of a TS/JS file is printed once, under `top level`.

How to move: nothing to do. A test that compares the whole `check` text sees one more line.

## 0.12.0

One rule for the reading commands with a name (D11 item 7), 2026-12-15.

Changed:
- `refs`, `impl` and `hover` take several names, each with an optional place, like `def` and `brief`: `groot refs FrameCounter hasFrameFlag`. Each name gets the answer of a call with that one name, in order, with one language server start. A failed name prints its error on stderr and the others are still answered (exit 1). Every flag applies to every name.
- `--offset` with several names is a usage error that names the command used (`groot refs <name> --offset N`).
- Only `rename` still says that it takes one name.
- `groot --help` shows the several-names form for `refs`, `impl` and `hover`.

How to move (**breaking**): a bare file name after a name of `refs`, `impl` or `hover` is now a second name, as in `def`. `groot refs load a.ts` answers for `load` and gives `no symbol named "a.ts"; …; for the file, write ./a.ts`. Write `./a.ts`, `src/a.ts` or `a.ts:<line>` for a place. The instructions block is unchanged.

## 0.11.0

Fixes from the first rescan of real use (D11 items 5 and 6), 2026-12-12.

Changed:
- `outline`: an entry of a symbol that spans several lines shows its range, `10-42  function load`, so an agent can read it with `sed -n` without a guess. One-line entries and names that share a line keep the line alone. This holds for TS, JS, CSS, HTML and JSON.
- `outline` of CSS: the group of more than 10 custom properties is `4-101  98 custom properties` (before: `98 custom properties (lines 4-101)`).
- `outline`: an arrow component with typed, destructured props, also with nested brackets or a parameter list over many lines, is labelled `function`, so its parameters, callbacks and plain locals are left out.
- `outline`: more than 10 properties right under a variable (`const styles = StyleSheet.create({…})`) are one entry, `733-795  24 properties`; `--depth` one larger lists them. Members of interfaces, classes and types are not grouped.
- `brief` takes several names, each with an optional place, like `def`.
- `refs`, `impl`, `hover` and `rename` with a second name say that they take one name (before: `file not found`).
- The instructions block names the `rg -n X a.ts`, then `sed -n` habit, and says that `outline` gives line ranges.

How to move: a script that reads `outline` lines must accept `<line>-<end>` before the entry. Paste the new instructions block (`groot instructions`).

## 0.10.1

One fix, 2026-12-10. The 0.10.0 tarball held `dist/cli.js`, the entry of the MCP server that was removed in 0.9.0. The package ships the whole `dist` folder, the build did not clean it, and an old build left the file in the maintainer's checkout. CI packs from a fresh checkout, so it was not seen.

Fixed:
- `bun run build` removes `dist` before it builds (the compile step is `build:js`), so a stale file cannot ship. A test (`test/pack.test.ts`) locks the packed file list.
- README: the line about the old package name names only `groot-mcp` and says nothing else.

How to move: nothing to do. Use 0.10.1 instead of 0.10.0.

## 0.10.0

The first release of `@apyrkh/groot`. It holds everything of 0.9.0, which was built but not published (the MCP server is removed, the package is renamed from `groot-mcp`, TypeScript and JavaScript only; see "Release notes 0.9.0"), plus the changes `trust-fixes` and `fit-habits`, 2026-12-10.

The idea: groot finds the place in code and gives exact line ranges. Read exactly those lines (`sed -n` is fine), not the whole file.

New:
- `groot at` in a symbol over 80 lines prints windows around the asked lines, with line numbers and `… lines a-b` gaps, instead of a cut that could hide the asked line. A window grows to hold a whole inner block (a local array, an object) of at most 80 lines.
- `groot outline` marks exported symbols (`export function a`, `export default class E`, `export function c as cc`) and lists re-exports as entries (`export * from "./button"`).
- `groot outline` takes several files (`groot outline src/*.ts`), with depth 1 and one budget of 300 entry lines; `--exports` shows only what each file exports (CommonJS exports are not read; such a file says so).
- `groot outline` of a test file lists `describe`, `it`, `test` and the hooks with their titles and ranges (`7-9  it("adds an item")`), at any depth. `at` and `grep` name a test the same way.
- `groot hover <name>` without a place first says where the name is (`name → file:line`).
- From `trust-fixes`: in a git worktree without its own install, a symbol is no longer listed twice (the worktree copy and the main checkout's copy); `refs` and `brief` also find the uses that bind to the main checkout's copy, and `rename` refuses with a reason. When the matches of a name are one top-level declaration and its same-named members, `def`, `refs`, `brief` and `hover` answer for the declaration and add one `also members:` line. `groot check` on a test file that only `tsconfig.test.json` includes checks it with that config (typescript-language-server), or says `not checked` (tsgo), instead of false errors. A body is cut only when more than 20 lines would be hidden. `grep` with `\|` and no hits says that `|` is the alternation. `--include`, `--exclude`, `-g` and `--glob` of `grep` get the groot way in the error.

Changed (output):
- `outline` prints `export` before exported top-level symbols; the servers' own entries on `export { … }` and `export default X;` lines are gone, so both engines print the same text.
- `outline` of test files lists test entries with ranges and no `function … callback` label.
- `grep` names the range of the symbol around a hit's symbol: `in method add (lines 9-13)`.
- `outline` of a folder is an error with a hint to pass its files.
- The instructions block is new: swaps that remove a guess, the line-range idea, every command, and facts (output is capped, tests are left out of `grep`, `;` chains commands).

How to move:
- From `groot-mcp` (0.8.1 or older): follow "How to move" of 0.9.0.
- Put the new block of `groot instructions` into your `AGENTS.md` or `CLAUDE.md` in place of the old one.

## 0.9.0

Built, not published (owner, 2026-12-10): 0.10.0 is the first published version, and it holds all of this.

groot is now one thing: the `groot` shell command. The MCP server is removed, and the package has a new name. Change `shell-only`, 2026-12-10.

Breaking:
- The MCP server is gone: the `groot-mcp` bin, the MCP tools `groot` and `groot_status`, and `groot instructions --mcp`. Use the `groot` shell command. `groot status` shows the language servers groot found.
- The package is `@apyrkh/groot` (it was `groot-mcp`). The command name is still `groot`. Every `groot-mcp` text that groot prints now says `groot`.
- The dependency `@modelcontextprotocol/sdk` is removed.

How to move:
- Remove the old package: `npm rm -g groot-mcp` (or `bun remove -g groot-mcp`), and install the new one: `npm i -g @apyrkh/groot` (or `bun add -g @apyrkh/groot`).
- Put the block of `groot instructions` into your `AGENTS.md` or `CLAUDE.md`.
- Remove the groot MCP entry from your agent (for Claude Code: `claude mcp remove groot`).

Not changed: the command name and every answer. Languages: TypeScript and JavaScript only for now; CSS, HTML and JSON keep their structure commands.

## 0.8.1

One fix after 0.8.0 (PR #115). The default install runs on Node and was not seen to hang; the hang was seen only with Bun as the runtime (`bunx --bun`, or the test suite), on a loaded machine.

Fixed:
- `refs`, `brief`, `rename` and `mv` could wait without end for the `git` child process that lists the files, when that process ended before groot was listening for its end. groot now sees that the process has already ended and starts it again, up to 3 times; its own time limit ends the wait. The same holds for the `ps` call behind the memory numbers of `groot_status` (#115).
- An error on the output pipe of that child process no longer can stop groot: it fails only that one read (#115).

## 0.8.0

groot 0.8.0 serves TypeScript and JavaScript, and reads the structure of CSS, HTML and JSON files. Everything since 0.7.0 (PRs #99-#110).

New:
- `groot status` in the shell: the language servers groot found for this project, and where from. It starts nothing (#99).
- `outline`, `at` and `grep` for `.css`, `.html`, `.htm`, `.json` and `.jsonc` files, with no language server (tree-sitter, three small grammar files in the package). `outline` lists rules, landmark elements and JSON keys; `at` and `grep` name the rule, element or key path around a hit. Every other command on these files says that groot reads only their structure (#104).
- `def` and `hover` at a place (`groot def card src/Card.tsx:9`) also ask the CSS Modules language server, when the project has `cssmodules-language-server` (in `node_modules/.bin` or on PATH) and the file imports a style file. groot never installs it. `GROOT_EXTRA_SERVERS=off` turns it off; `groot status` lists it (#106).
- `refs`, `brief`, `rename` and `mv` add a note when the name or path also appears in `.astro`, `.vue`, `.svelte`, `.mdx` or `.html` files that no server reads, for example `(also 1 text mention in 1 .vue file, not checked)`. These files are never edited (#100).
- `outline` of a TSX component shows its named handlers, hook values (`const [open, setOpen]`) and hook callbacks (`useEffect() callback`); components wrapped in `memo` or `forwardRef` show them too (#101).
- `hover` on an interface, or on a value whose type is one interface, lists the members (`4 members of TodoListProps`, up to 30; `N own members of X extends Y` when it extends another type) (#101, #110).
- `grep <folder>` works in a folder that the scan skips, for example `node_modules/<package>` (#100).
- `outline` and `at` on CSS, HTML and JSON add a `(parse errors near line N …)` note when the file does not parse (#110).

Changed (output or behaviour):
- Python and Java support is removed: the providers, their environment variables and the code for them. Their files get the "no provider" answer. The last version with them is 0.7.0 (#105).
- `grep` prints `-- other files --` before hits in files that are not TypeScript or JavaScript. It was `-- not TS/JS: text only --` (#104).
- When two servers answer `def` or `hover` at a place, each answer is labelled `[typescript]` or `[cssmodules]`. With one answer there is no label (#106).
- `impl` leaves out object literals without a name (`return {`, arguments, default values) and says how many it left out. This also holds for `impl <Type.method>` (#100, #110).
- `refs`, `brief` and `rename` of a local variable of a function no longer print the "text mentions" note (#110).
- One-shot shell calls stop the language server faster: they wait at most 250 ms for `shutdown` and 350 ms for exit, then kill it. The answer is already printed, and `rename` and `mv` have written their files by then. The MCP server keeps its longer limits (#109).
- `groot --help`, `groot instructions` and the MCP `instructions` mention CSS, HTML and JSON (#104).
- `groot status` shows an engine search that failed as `not found` with the reason (#110).

Fixed:
- A cold shell call on a large repo no longer waits 2 s after the answer when tsgo crashes while it shuts down; the wait ends when the process exits (#109).
- `grep` and `at` on minified or bundled JavaScript take milliseconds, not 20 s to 2 minutes. A file with a line over 50,000 characters still gets no symbols; `grep` shows its hits with a note (#103).
- `impl` no longer takes a `{` in a string, template, comment or regex for an object literal (#110).
- `symbols` labels are read around the name as a whole word (#110).

Upgrade notes:
- The package has a new runtime dependency, `web-tree-sitter`, and a `grammars/` folder with three `.wasm` files.
- A script that reads the `grep` separator line must use `-- other files --`.

## 0.7.0

One API (`mcp-sync`). The command line is the API of groot, in a shell and over MCP.

New:
- The `groot` shell command, installed next to `groot-mcp` by `npm i -g groot-mcp` (or `bun add -g groot-mcp`). It takes a symbol name, with no file or column. When a name has several matches, it prints one ready command per match and exits with code 2; it never picks one. When the name search was cut, it says "at least N" and runs nothing, so `rename` never works from an incomplete list.
- The commands: `def` (several names in one call, `--no-body`, `--type`), `impl`, `at`, `grep`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv`, `instructions`. `groot --help` lists every flag.
- The MCP server takes the same command lines and returns the same text. It has two tools: `groot` (one argument, `command`; it runs every command, `rename` and `mv` included, so it is not marked read-only) and `groot_status`.
- One instructions block with two forms: `groot instructions` for a shell, `groot instructions --mcp` for the MCP tool. The server sends the MCP form as its `instructions`.
- Codex CLI works; `codex exec` needs `mcp_servers.groot.default_tools_approval_mode="approve"` (README). This approves writes too.

Changed:
- Printed paths are relative to the working directory (over MCP: the client's root).
- Hints are flags (`+3 more → --offset 20`, `--depth 2`, `--snippets`, `--dry-run`); notes name commands (`groot symbols`, `groot check`).

Fixed:
- A file move no longer fails with tsgo when the server also returns unrelated edits under `node_modules` (#82). The bug is in 0.6.0.
- References, rename and name lookup in JavaScript projects without a `tsconfig.json` or `jsconfig.json` find every file (#81).

Removed:
- The 10 typed MCP tools of 0.6.0, with no alias: `lsp_definition`, `lsp_references`, `lsp_hover`, `lsp_diagnostics`, `lsp_rename`, `lsp_move_file`, `lsp_workspace_symbol`, `lsp_fix_imports` (#73), `outline` and `symbol_brief`.
- The `occurrence` input (use `<file>:<line>:<col>`).
- The `groot_guide` prompt, the `groot://guide` resource, `skills/groot/SKILL.md` and `skills/groot/agent-instructions.md`.

Frozen:
- Python and Java stay at their 0.6 level: they still work, through the same commands, with no new features (#76).

Upgrade notes from 0.6.0:
- The MCP tools are now `groot` and `groot_status`. Allow-lists and instructions that name an old tool must be replaced. The old calls as commands: `lsp_references` → `refs`, `lsp_definition` → `def` (`--type`, or `impl` for implementations), `lsp_hover` → `hover`, `symbol_brief` → `brief`, `lsp_diagnostics` → `check`, `outline` → `outline`, `lsp_workspace_symbol` → `symbols`, `lsp_rename` → `rename`, `lsp_move_file` → `mv`.
- Symbols are addressed by name; a file and a line are needed only when groot lists several matches.
- Allowing the `groot` tool allows renames and moves. `--dry-run` previews.
- Use `groot instructions` or `groot instructions --mcp` in place of `SKILL.md`, the prompt and the resource.
- The package has a second bin, `groot`. A global install puts it on PATH next to `groot-mcp`.
