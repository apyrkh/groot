# ts-provider Specification

## Purpose
The TS provider maps TypeScript and JavaScript files to a TS language server and picks the engine, its binary and the TypeScript it uses, following A4 and the "project first" rule.

## Requirements

### Requirement: File mapping
The TS provider SHALL claim `.ts .tsx .mts .cts .js .jsx .mjs .cjs` and give each file the matching LSP languageId (`typescript`, `typescriptreact`, `javascript`, `javascriptreact`). All of them SHALL share one server per root.

#### Scenario: Mixed files
- **WHEN** calls name a `.ts` file and a `.jsx` file in the same root
- **THEN** both use one server, and the `.jsx` file is opened as `javascriptreact`

### Requirement: Engine choice
The TS provider SHALL choose the engines for each root, in order; the first one that starts serves the root:

- `GROOT_TS_ENGINE` unset or empty, and `GROOT_TS_SERVER_PATH` unset: `tsgo`, then `typescript-language-server`, on every root. When tsgo publishes diagnostics for a TypeScript config of the root with code `TS5102`, `TS5108` or `TS5090` (an option TS 7 removed), the root SHALL be served by `typescript-language-server`: at start through the engine fallback (one warning line), later by switching the running server (one info line).
- `GROOT_TS_ENGINE` unset or empty, and `GROOT_TS_SERVER_PATH` set: `typescript-language-server` only.
- `GROOT_TS_ENGINE=tsgo`: `tsgo`, then `typescript-language-server`.
- `GROOT_TS_ENGINE=ts-ls`: `typescript-language-server` only. `GROOT_TS_ENGINE=vtsls`: `vtsls` only.
- Any other value SHALL log a one-line warning and be treated as unset.

#### Scenario: Default
- **WHEN** `GROOT_TS_ENGINE` is unset and the root has `typescript@6`
- **THEN** the server is the bundled TypeScript 7 `tsc --lsp --stdio`, with ts-ls as the fallback

#### Scenario: Default on a TS 7 workspace
- **WHEN** `GROOT_TS_ENGINE` is unset and the root has `typescript@7`
- **THEN** the server is `tsc --lsp --stdio` from that TypeScript, with ts-ls as the fallback

#### Scenario: Opt-in on a TS 6 workspace
- **WHEN** `GROOT_TS_ENGINE=tsgo` and a TypeScript 7 `tsc` is on `PATH`
- **THEN** that `tsc` runs with `--lsp --stdio`, not the bundled one

#### Scenario: Way back
- **WHEN** `GROOT_TS_ENGINE=ts-ls` and the root has `typescript@6`
- **THEN** the server is `typescript-language-server --stdio` with the workspace TypeScript 6, and no tsgo process starts

#### Scenario: Unknown engine
- **WHEN** `GROOT_TS_ENGINE=foo`
- **THEN** a warning is logged and the default choice is used

#### Scenario: Config with a removed option
- **WHEN** `GROOT_TS_ENGINE` is unset and the root's `tsconfig.json` sets `baseUrl` with `ignoreDeprecations: "6.0"`
- **THEN** the first call is answered by `typescript-language-server`, and the log has one warning line that names tsgo and the removed option

### Requirement: Workspace TypeScript
The workspace TypeScript SHALL be the first `node_modules/typescript` found from the folder of the file whose call starts the server, up to the server root (the root's own when there is no such file or it is outside the root). When none is found there, it SHALL be the only `node_modules/typescript` in a folder one or two levels below the root (skipping hidden folders, `node_modules`, `dist`, `build` and `coverage`), if there is exactly one; else there is none. One server serves the root: if packages under it have different TypeScript versions, the file that starts the server decides (a known limit). groot SHALL log one info line with the TypeScript version and source, with the source `workspace` for the root's own, else `workspace <path relative to the root>`.

#### Scenario: TypeScript only in a nested package
- **WHEN** the root has no `node_modules/typescript` and the first call names a file in `app/`, which has one
- **THEN** that TypeScript is used (and its `tsc` runs as tsgo when it is version 7 or later), and the source is `workspace app/node_modules/typescript`

#### Scenario: Start file outside the only nested package
- **WHEN** the root has no `node_modules/typescript`, only `packages/app/` has one, and the first call names `scripts/build.ts`
- **THEN** the TypeScript of `packages/app` is used; with a second nested install, none is guessed and the bundled TypeScript is used

### Requirement: Binary resolution
The ts-ls and vtsls binary SHALL be found in this order: `GROOT_TS_SERVER_PATH`, the root's `node_modules/.bin`, `PATH`, then the bundled copy (`typescript-language-server` only). The `tsgo` binary SHALL be found in this order: `GROOT_TS_SERVER_PATH` (only with `GROOT_TS_ENGINE=tsgo`), the workspace TypeScript when its version is 7 or later, a `tsc` on `PATH` whose package is TypeScript 7 or later, then the bundled TypeScript 7. For a `tsc` of a TypeScript package, groot SHALL start the native binary of its platform package (`@typescript/typescript-<os>-<cpu>`, resolved from the package as Node does) directly, so the server is one process; when that is not found, it SHALL start the package's `bin/tsc` script through the runtime that runs groot. If no binary is found, the error SHALL be one line that names the engine and the places checked. When ts-ls runs as the fallback of `tsgo`, it SHALL NOT use `GROOT_TS_SERVER_PATH`.

#### Scenario: Project binary wins
- **WHEN** the root has `node_modules/.bin/typescript-language-server`
- **THEN** that binary is used, not the bundled one

#### Scenario: vtsls missing
- **WHEN** `GROOT_TS_ENGINE=vtsls` and no `vtsls` binary is found
- **THEN** the call returns an error that names `vtsls` and how to install it

#### Scenario: tsc on PATH is TypeScript 6
- **WHEN** the root has `typescript@6` and the `tsc` on `PATH` belongs to TypeScript 6
- **THEN** the bundled TypeScript 7 runs as tsgo, and `groot status` shows `tsgo` as `bundled`

### Requirement: TypeScript resolution
For ts-ls and vtsls, the provider SHALL use the root's own `typescript` when its version is below 7 and it ships `lib/tsserver.js`. Otherwise it SHALL use the bundled TypeScript 6. When the root has `typescript` 7 or later, this choice SHALL be logged as one info line (it happens only when ts-ls or vtsls was asked for, or as the fallback of `tsgo`). The chosen TypeScript and its source (`workspace` or `bundled`) SHALL be logged at info level.

#### Scenario: Workspace TS 6
- **WHEN** the root has `typescript@6` with `lib/tsserver.js`
- **THEN** the engine is pointed at it and the log says `workspace`

#### Scenario: Workspace TS 7
- **WHEN** `GROOT_TS_ENGINE=ts-ls` and the root has `typescript@7`
- **THEN** the engine is pointed at the bundled TypeScript 6, and no warning line is logged

### Requirement: Engine settings and signals
For `typescript-language-server`, the provider SHALL pass `hostInfo: "groot"` and the chosen `tsserver.path` in `initializationOptions`. For `vtsls`, it SHALL answer `workspace/configuration` with the chosen TypeScript and `autoUseWorkspaceTsdk: false`. `$/typescriptVersion` SHALL be logged when it arrives and SHALL NOT be used for readiness.

#### Scenario: Version notice
- **WHEN** `typescript-language-server` sends `$/typescriptVersion`
- **THEN** its version and source are logged at info level and readiness does not change

#### Scenario: Host name
- **WHEN** `typescript-language-server` is started
- **THEN** its `initializationOptions` hold `hostInfo: "groot"`

### Requirement: Project grouping for dependent projects
For the "open dependent projects" step, the TS provider SHALL group files by their nearest directory with a `package.json`, a `tsconfig.json` or a `jsconfig.json`, and by kind (spec files such as `*.test.*`, `*.spec.*` or files under `test/`, `tests/`, `__tests__/`, against build files). It SHALL skip what "Source in build folders" leaves out. Reason: tsserver finds a file's project by the nearest `tsconfig.json` or `jsconfig.json`, so a folder with its own config is its own project even without a `package.json`.

The provider SHALL mark a file as isolated (see lsp-lifecycle) in two cases. Reason: a file that no config owns is an inferred project of its own, which tsserver sees only while it is open.

1. **Unlinked test config (v0.2.1).** When a package has `tsconfig.json` and a sibling test config (`tsconfig.<x>.json` where a dot- or dash-separated part is `test`, `tests`, `spec`, `specs`, `e2e`, `vitest`, `jest`, `unittest` or `testing`) that `tsconfig.json` does not link through a sibling path in `references` or `extends` (read as JSON with comments), and `tsconfig.json` leaves tests out (an `exclude` entry names tests, it has `files` or `extends` and no `include`, or its `include` misses a `test`, `tests`, `spec`, `e2e` or `__tests__` folder of the package), each test file of that package is isolated.
2. **No config owns the file.** When the root holds at least one `tsconfig.json` or `jsconfig.json`, a file is isolated when no config owns it: not its nearest config, and not a config that it links in `references` (followed further) and whose folder holds the file. An ancestor config does not count: tsserver may put the file in that project (TypeScript 5.6 and later) or in an inferred one, and opening another file of the file's group loads neither, so the file must be opened itself. A config owns a file unless it clearly leaves it out:
   - it has `files` and no `include` and no `extends`, and `files` does not list the file (for example a solution config with `files: []`);
   - no entry of its `include` matches the file; with no `include` (and no `files`) the entry is `**/*`. Entries match as in the compiler. An entry is a folder with all its files only when its last name has no dot and no wildcard (`.` stands for the name of the config's folder); any other entry names files only, so `src/*` does not match `src/util/x.ts`, and `.storybook` matches nothing. A wildcard (`*`, `**` or `?`) at the start of a name does not match a dot, so `**/*` leaves out `.storybook/preview.ts` and `.lint.ts`; `.storybook/*` matches the first. A wildcard does not enter `node_modules`, `bower_components` or `jspm_packages`, and `*` does not match a `.min.js` ending;
   - an `exclude` entry matches the file;
   - `files` does not list the file, and the config also loads a file of the same folder and name with an extension of higher priority, as in the compiler. The order is `.ts`, `.tsx`, `.d.ts`, `.js`, `.jsx`; `.mts`, `.d.mts`, `.mjs`; and `.cts`, `.d.cts`, `.cjs`. Of `.d.ts` with `.js` or `.jsx`, `.mts` with `.d.mts`, and `.cts` with `.d.cts` the compiler loads both, unless the lower one comes first, by the order of the `include` entries and then by name. A file that git ignores hides others too. In a build folder such a hidden file is still source (see "Source in build folders");
   - the file is JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`), the config is a `tsconfig.json` with no `extends`, and `compilerOptions` sets neither `allowJs` nor `checkJs`.

   A config that cannot be read, an `extends` that cannot be read with no local `include`, or an entry that cannot be parsed counts as `**/*`, so a wrong guess never isolates a whole package: such a config owns every file under it but those with a name in their path that starts with a dot. A file with no config above it is isolated. When the root holds no `tsconfig.json` or `jsconfig.json` at all, every file is isolated by this rule: both engines (tsgo and typescript-language-server) then build one inferred project from the open files and what they import, so a file that uses the name is seen only once it is open.

The rules read only the file names that the tree scan found and the config files of its folders (`tsconfig.json`, `jsconfig.json` and their test configs and linked configs), once per step. On macOS and Windows, config paths match without case, as tsserver does there.

#### Scenario: Spec and build in one package
- **WHEN** a package has `src/a.ts` and `src/a.test.ts` that both use the identifier
- **THEN** they are two groups, and one file of each is opened

#### Scenario: Root folder with its own tsconfig
- **WHEN** the root has `package.json` and `tsconfig.json`, and `e2e/` has its own `tsconfig.json` and no `package.json`
- **THEN** `e2e/` files and other root files are in different groups, and one file of each group that uses the name is opened

#### Scenario: Script that no config owns
- **WHEN** the root `tsconfig.json` has `files: []` and `references` to packages only, and `scripts/check.mjs` imports and calls the symbol
- **THEN** `refs` lists `scripts/check.mjs`, or names it as `not searched` when the cap cuts it

#### Scenario: Unknown include
- **WHEN** a package `tsconfig.json` has an `extends` that cannot be read and no local `include`
- **THEN** its files, but those with a dot name in their path, are not isolated by rule 2, and the package is still one group

#### Scenario: File in a dot folder
- **WHEN** the root `tsconfig.json` has no `include`, and `.storybook/preview.ts` imports and uses the symbol by a relative path
- **THEN** the file is isolated, `refs` lists it, and `rename` edits it, on tsgo and on ts-ls

#### Scenario: Files of one name
- **WHEN** `tsconfig.json` has `allowJs` and includes `src`, and `src/used.ts` and `src/used.js` both import and use the symbol
- **THEN** `src/used.js` is isolated, `refs` lists it, and `rename` edits it, on tsgo and on ts-ls

#### Scenario: Plain JavaScript with no config
- **WHEN** the root has a `package.json` and `.js`, `.mjs` and `.jsx` files and no `tsconfig.json` or `jsconfig.json`, and three files import `joinPath` from `src/path.js`
- **THEN** `refs` from the declaration lists all three files and `rename` edits all of them, on tsgo and on ts-ls

### Requirement: Outline labels
The TS provider SHALL give `outline` labels from the declaration line, because ts-ls reports a type alias as a variable and tsgo as a class. A keyword directly before the symbol's own name SHALL give the label: `type`, `interface`, `enum`, `class`, `function`, `namespace` (also for `module`), `const`, `let` or `var`; a `const`, `let` or `var` whose value starts with an arrow function or a function expression SHALL be labelled `function` (a value that only holds an arrow, like `xs.map((x) => x)`, keeps the keyword). A child of an enum SHALL be labelled `member` (ts-ls reports a constant). A property or field that is an accessor (`get`/`set`) or whose value starts with a function SHALL be labelled `method` (tsgo reports accessors as properties), so its locals are left out. A top-level symbol on an `import` line, or inside the `{ … }` list of an import split over lines, SHALL be left out (tsgo lists import bindings). In any other case the LSP kind decides. On a line over 4000 characters (minified or bundled code) the rules SHALL see only the 4000 characters around the name (a cut inside a word moved to the word's end), and each other such line only its first 4000, so the cost of a label does not grow with the line.

#### Scenario: Type alias
- **WHEN** the line is `export type Config = { a: number };` and the symbol is `Config`
- **THEN** the label is `type`

#### Scenario: Arrow function constant
- **WHEN** the line is `export const f = async (x: number) => x;`
- **THEN** the label is `function`

#### Scenario: Value that holds an arrow
- **WHEN** the line is `export const doubled = [1, 2].map((x) => x * 2);`
- **THEN** the label is `const`

#### Scenario: Enum member on the enum line
- **WHEN** the line is `enum Color { Red, Green }`, the symbol is `Green` and its parent is the enum
- **THEN** the label is `member`, not `enum`

#### Scenario: Accessor and arrow-valued member
- **WHEN** the property `size` is on the line `get size(): number {`, or `onClick` on `onClick = (e: number) => {`
- **THEN** the label is `method`

#### Scenario: Import binding
- **WHEN** the line is `import { add } from "./math";`, or the symbol is on a line `  add,` of an import list that starts with `import {` on an earlier line
- **THEN** the symbol is left out

### Requirement: Workspace symbol search
The ts-ls and vtsls engines SHALL set `workspaceSymbolPerProject`, because tsserver searches only loaded projects. The tsgo engine SHALL NOT; it SHALL set `workspaceSymbolQueryProjects`, because tsgo searches only its loaded projects (those of open files and those a root config references) and does not say which ones these are. The ts-ls engine SHALL answer a workspace search itself with `navto` of tsserver for all loaded projects (`workspace/executeCommand` `typescript.tsserverRequest`, no file), mapped to `SymbolInformation` with LSP kinds, because ts-ls passes its most recently used file to `navto` and so searches only that file's projects. When that request fails, the standard `workspace/symbol` SHALL be used. The vtsls engine SHALL drop the `()` that vtsls adds to function and method names. The TS provider SHALL call tool configs (`*.config.*`), dotfiles and declaration files auxiliary, so the warm-up opens them last.

#### Scenario: Last used file does not narrow the search
- **WHEN** the files of all fixture packages are open and the last file used is in `app-a`
- **THEN** a search for a symbol of `core` finds it on ts-ls, as on tsgo

#### Scenario: tsgo
- **WHEN** the TS 7 fixture is served by tsgo and the call has no open document
- **THEN** the symbols of all packages are found

#### Scenario: tsgo, monorepo with no root config
- **WHEN** tsgo serves a monorepo whose packages each have a `tsconfig.json`, the root has none, and two packages declare `makeWidget`
- **THEN** a search for `makeWidget` lists both declarations, and `groot rename makeWidget <new>` lists both and exits 2

#### Scenario: vtsls function names
- **WHEN** vtsls answers `lookupToken()` for a function
- **THEN** the match is named `lookupToken`

### Requirement: Diagnostics on a TS 6 workspace
When tsgo serves a root whose workspace TypeScript is below 7 (or the root has none), `check`, and any tool whose answer holds diagnostics, SHALL NOT use tsgo. It SHALL use a separate `typescript-language-server` server for that root with the TypeScript chosen by the TypeScript resolution rule. That server SHALL start at the first such call of a command and open only the files those calls need. When the engine that serves the root is not tsgo, or the workspace TypeScript is 7 or later, the serving server SHALL answer diagnostics itself and no second server SHALL start.

#### Scenario: Error only TS 7 reports
- **WHEN** a file of a TS 6 workspace has code that TS 7 reports as an error and TS 6 does not, and the agent calls `check` on it
- **THEN** the answer has no error for it

#### Scenario: Diagnostics server starts lazily
- **WHEN** the agent calls `refs` and `rename` on a TS 6 workspace and never `check`
- **THEN** only the tsgo server runs for that root

#### Scenario: TS 7 workspace
- **WHEN** the agent calls `check` on a workspace with `typescript@7`
- **THEN** tsgo answers and no second server starts

### Requirement: tsgo move edits that keep the same path
The tsgo engine SHALL name as unrelated to a move (`EngineSetup.unrelatedMoveEdit`) an edit whose old and new texts, without one pair of surrounding quotes, are both relative paths (`.`, `..`, `./…`, `../…`), differ, are both folder-only forms or both not (a folder-only form ends with `/`, `.` or `..`: TS never resolves it to a file), and name the same path from the edited file's folder. tsgo adds such edits to `workspace/willRenameFiles`: it rewrites every relative import it cannot resolve into a shorter form, in any file. Other edits, and every edit of the other TS engines, SHALL NOT be named.

#### Scenario: Shorter form of the same path
- **WHEN** `node_modules/dep/internal/types.d.mts` gets `../../../node_modules/x/index.d.ts.mjs` → `../../x/index.d.ts.mjs`
- **THEN** the edit is named unrelated

#### Scenario: Import of the moved file
- **WHEN** `src/a.ts` gets `./math` → `./lib/math`
- **THEN** the edit is not named

#### Scenario: Folder-only form
- **WHEN** `src/x/index.ts` moves to `src/x.ts` and `src/a.ts` gets `./x/` → `./x`
- **THEN** the edit is not named (after the move `./x/` no longer resolves)

#### Scenario: Not a relative path
- **WHEN** an edit changes `@/x` to `./x`
- **THEN** the edit is not named

### Requirement: Locate the engines without starting them
Each TypeScript engine (`tsgo`, `typescript-language-server`, `vtsls`) SHALL tell where its binary is for a root without starting it, with the same lookup order as the start: override variable, the root's `node_modules`, `PATH`, then the bundled package. The answer is found (source, file, and the TypeScript version where cheap) or not found (the places checked, and the command to get it unless an override caused the miss). It SHALL NOT throw. The provider SHALL list its environment settings (`GROOT_TS_ENGINE`, `GROOT_TS_SERVER_PATH`) when they are set.

#### Scenario: Same lookup as the start
- **WHEN** an engine is found by `locate` and then started
- **THEN** the file `locate` names is the file that starts

#### Scenario: Bundled script
- **WHEN** an engine is only bundled and runs as a script under groot's runtime
- **THEN** the path is the script, not the runtime

### Requirement: Files that use TS code and no server reads
The TS provider SHALL name `.astro`, `.vue`, `.svelte`, `.mdx` and `.html` as the files that can use TS/JS code (an import, a component tag, a script) but that no server of groot reads, for the notes of read-tools "Text mentions in files no server reads". A file that a provider claims SHALL never count as such a file.

#### Scenario: A Svelte file
- **WHEN** `src/App.svelte` imports `formatDate`
- **THEN** it counts toward the note of `groot refs formatDate`

### Requirement: Nameless object literals
For an implementation target, the TS provider SHALL name the target a nameless object literal when the character at its start is `{` and the text before it (on its line, or at the end of the previous non-blank line when nothing is before it) does not end in one of: `const`/`let`/`var` with a name and an optional type, then `=`; a member assignment (`this.store =`, `module.exports =`); a class property (a name at the start of the line, after optional modifiers, with an optional type, then `=`), unless the previous non-blank line ends in `(` or `,` (a parameter of a signature over several lines); `export default`. A `{` after an open `(` (more `(` than `)` in that text) SHALL be nameless: an argument or a default value. Classes and class expressions SHALL never be nameless object literals (a member named like `className` is not a class). Any other target (a method or a property, for `impl` on a method) SHALL be nameless when it is a member of such an object literal: the innermost `{` around it (from the ranges of the language server; without them the target is not nameless) does not follow a name, a `)`, a `>`, a `}` or a string (a class body, a block or the body of `declare module "x"`; `return`, `yield`, `await`, `default`, `case`, `in` and `of` are not names here), and that `{` is nameless by the rule above.

#### Scenario: Rules on both engines
- **WHEN** `impl Store` runs on tsgo and on typescript-language-server with targets `class MemoryStore implements Store`, `return {`, `export const nullStore: Store = {`, `export const other = { … } satisfies Store`, `const StoreClass = class implements Store` and a default parameter `s: Store = { … }`
- **THEN** both engines list the class, `nullStore`, `other` and `StoreClass`, and leave out `return {` and the default parameter

#### Scenario: A default value in a signature over several lines
- **WHEN** a target `{` follows `  options: Opts =` and the previous line is `export function make(`
- **THEN** the provider names it a nameless object literal

#### Scenario: Members of a method
- **WHEN** `impl Store.get` runs on both engines with `get` in a class, in `nullStore: Store = {`, in `other = { … } satisfies Store`, in a class expression, in `return {` and in an object passed as an argument
- **THEN** both engines list the class, `nullStore`, `other` and the class expression, and leave out the members of `return {` and of the argument, counted in the note

#### Scenario: A member assignment
- **WHEN** a target `{` follows `this.store =` in a constructor
- **THEN** the provider does not name it nameless

#### Scenario: Member below JSX text
- **WHEN** a component above has a text with one backtick, and `impl Shape.area` has targets in `return { area() {…} }`, in `const named: Shape = { … }` and in a class
- **THEN** both engines list `named` and the class, and leave out the member of `return {`

#### Scenario: Member of an interface in an ambient module
- **WHEN** `impl` of a property has a target in an interface inside `declare module "x" { … }`
- **THEN** both engines list it

### Requirement: Exports in the outline
The TS provider SHALL give the export data of outline "Export marks" from the export statements of the file, because neither engine says in its document symbols what is exported. Where a statement starts and ends SHALL come from the language server, so the word `export` in a comment, a string, a template string, a regex literal or JSX text SHALL NOT be read, and none of them SHALL hide a later export. A top-level symbol SHALL be exported when its name is in an export statement that declares it: `export`, then the declaration (also with `default`, `declare`, `abstract`, `async` or a decorator in between, and with a decorator before `export`), so every name of a destructuring `const`, `let` or `var` or of a declaration over several lines counts, and another symbol on the same line does not (a name that only starts with a keyword, as `typeDefs`, is not a declaration); when it is named in an `export { … }` list without `from` (also over several lines; `a as b` gives the alias `b`, `a as "b-c"` the alias `"b-c"`), or when it is the name in `export default <name>;` (then it is the default export). A name of a list or of `export default <name>;` that no top-level symbol has (an imported name) SHALL be an entry of its own, labelled `export`, at the statement's line. Any other `export default …` (an anonymous function or class, an expression) SHALL be an entry `export default <first line of its text, without comments>`, in place of the symbol a server names `default` for it. `export = …`, `export import a = …` and `export as namespace X` SHALL be entries with their first line in the same way. An export in the body of a module or a namespace (`declare module "x" {`) is not an export of the file and SHALL NOT be an entry. `export` MAY stand on a line of its own or after another statement on the same line, and comments MAY stand anywhere in a statement. Re-exports SHALL be `export *`, `export * as <name>`, `export { … }` and `export type { … }` with `from`, also over several lines. The symbols that a server lists on an export statement line (tsgo lists the names of an `export { … }` list and of a re-export, typescript-language-server lists `default` for `export default <name>;`) SHALL be left out of the outline. CommonJS exports are not export data; a file that has CommonJS exports and no other export data SHALL say so in the exports view: `<file> — no exports found (CommonJS exports are not read)`, also when several files are outlined.

#### Scenario: Same marks on both engines
- **WHEN** a fixture file with every form above is outlined with tsgo and with typescript-language-server
- **THEN** the two outputs are equal, and each exported symbol is marked once

#### Scenario: Export list over several lines
- **WHEN** a file ends with `export {` / `  parse,` / `  format as fmt,` / `};`
- **THEN** `parse` is marked `export` and `format` is marked `export` with ` as fmt`

#### Scenario: CommonJS
- **WHEN** a `.cjs` file sets `module.exports = { run }`
- **THEN** `run` is not marked, and `--exports` prints `src/x.cjs — no exports found (CommonJS exports are not read)`

#### Scenario: Forms that are easy to read wrong
- **WHEN** a file has `export * from` and `export { x }` lines inside a template string, `export const { left, right } = …`, `export { a, a as again }` for an imported `a`, and `export default function () {…}`
- **THEN** `--exports` lists `export const left, right`, `export a, a as again` and `export default function () {`, and nothing from the template string, on both engines

#### Scenario: A name that starts with a keyword
- **WHEN** a file has `const typeDefs = …` and `export default typeDefs;`
- **THEN** the entry is `export default const typeDefs`

#### Scenario: Regex or JSX text with a quote
- **WHEN** a `.tsx` file has a regex literal with a backtick, a component with the text `don't` and one with a single backtick, and exports after them
- **THEN** `--exports` lists all of these exports, on both engines

#### Scenario: Export on its own line
- **WHEN** `export` is on line 3 and `const two = 2` on line 4
- **THEN** `two` is marked `export`, and `--exports` lists it at line 4

#### Scenario: Two statements on one line
- **WHEN** a line is `const left = 1; export const right = 2; export { left };`, or `namespace Inner { const a = 1; export const b = 2; }`
- **THEN** `left` and `right` are marked `export`, and `Inner` is not

#### Scenario: Decorators
- **WHEN** a file has `@Tag({ a: 1 })` and `export class A {}` on the next line, and `@Tag() export class B {}` on one line
- **THEN** `A` and `B` are marked `export`, on both engines

#### Scenario: Ambient module and `export =`
- **WHEN** a `.d.ts` file has `declare module "*.css" { const classes: object; export default classes; }`, and another one has `export = lib;`
- **THEN** `--exports` says `no exports` for the first and lists `export = lib` for the second

#### Scenario: A file that starts with a block
- **WHEN** a file starts with `{ setup(); }` and ends with `export function run() {}`
- **THEN** `run` is marked `export`, on both engines

#### Scenario: Comment inside a list
- **WHEN** a file has `export { tick as Zed, /* note, more, } */ one as W };`
- **THEN** `tick` is marked with ` as Zed` and `one` with ` as W`

### Requirement: Test calls in the outline
Every call with a title of `describe`, `it`, `test`, `suite`, `context`, `bench`, `xdescribe`, `fdescribe`, `xit`, `fit` or `xtest`, with any of `.only`, `.skip`, `.todo`, `.concurrent`, `.sequential`, `.fails`, `.failing`, `.fixme`, `.serial`, `.describe`, `.step`, SHALL be a test entry, whatever its callback: written in place, wrapped, named or missing, with options before or after it. So SHALL a call of `beforeAll`, `beforeEach`, `afterAll` or `afterEach` with an argument, also as a member of `test` or `it` (`test.beforeEach(…)`), and of `before` or `after` when the name is the runner's own and the call holds a function or has one name as its only argument. A wrapper, options or a callback SHALL NOT be an entry. Both engines SHALL agree.

#### Scenario: Forms of test calls
- **WHEN** a test file holds `describe`, `it`, `it.skip`, `test.only`, `test.describe`, `beforeEach` and a nested `describe` with a `function () {}` callback
- **THEN** each is a test entry with its range, the names are `describe("cart")`, `it("adds an item")`, `it.skip("skipped one")`, `test.only("only one")`, `test.describe("playwright style")`, `beforeEach()`, `describe("nested")`, and tsgo and typescript-language-server give the same outline

#### Scenario: Long title
- **WHEN** a test title has 160 characters, and another has 340
- **THEN** the first name shows the whole title, and the second its first 300 characters and `…`, the same on both engines

#### Scenario: Computed title
- **WHEN** a line is `it(name + " computed", () => {`
- **THEN** the name is `it(name + " computed")`

#### Scenario: Each table
- **WHEN** a file holds `test.each([[1, 2]])("adds %i", (a, b) => {…})` on lines 28-30 inside `describe("cart", …)`
- **THEN** the entry is `28-30  test.each("adds %i")` under `describe("cart")`, on both engines

#### Scenario: Callback that is not written in place
- **WHEN** a file holds `test("wrapped", wrap(() => {…}))` on lines 3-5, `test("named", check);`, `it.todo("later");`, `test("options", { timeout: 5 }, check);` and `beforeEach(reset);`
- **THEN** the entries are `3-5  test("wrapped")`, `test("named")`, `it.todo("later")`, `test("options")` and `beforeEach()`, each with the range of its call, and there is no entry for `wrap` or `timeout`

#### Scenario: Short names, failing tests and other hooks
- **WHEN** a test file holds `xit("a", f)`, `fdescribe("b", f)`, `test.failing("c", f)`, `test.beforeEach(f)`, `before(() => {})` and `after(reset)`
- **THEN** each is an entry; `before(a, b)` and `after({ a: 1 })` are none

#### Scenario: Title on its own line
- **WHEN** `test(` is on line 6, the title on line 7, `() => {},` on line 8 and `);` on line 9
- **THEN** the range is `6-9`

#### Scenario: Against the TypeScript parser
- **WHEN** the tests run
- **THEN** a test compares the outline of each of this repo's test files with the test calls that the TypeScript parser finds: count, title and range are equal, on both engines

### Requirement: Table and conditional test calls
A call `<callee>.<maker>(<arguments>)(<title>, …)`, with a test callee and the maker `each`, `for`, `skipIf`, `runIf`, `todoIf` or `if`, SHALL be a test entry `<callee>.<maker>(<title>)`, without the maker's arguments and with the title rules of "Test calls in the outline". Its range SHALL be the whole call, as the language server gives it. Text in a string or a comment SHALL NOT make an entry.

#### Scenario: Table and title over several lines
- **WHEN** `test.each([` starts on line 5, the table ends with `])(` on line 8, the title `"adds $a"` is alone on line 9 and the call ends on line 13
- **THEN** the entry is `5-13  test.each("adds $a")`, with no entry for the table's properties

#### Scenario: Table as a tagged template
- **WHEN** a call is written as `test.each` with a tagged template table, then `("adds $a", ({ a }) => {…})`
- **THEN** the entry is `test.each("adds $a")` with the range of the whole call

#### Scenario: Group with a table
- **WHEN** a file holds `describe.each([1, 2])("size %d", () => { test("fits", …) })` at the top level
- **THEN** the entry is `describe.each("size %d")` with `test("fits")` under it, and there is no entry `function <function>`

#### Scenario: Conditional test
- **WHEN** a file holds `test.skipIf(isCI)("needs a screen", () => {…})`
- **THEN** the entry is `test.skipIf("needs a screen")`

#### Scenario: Call in a string or a comment
- **WHEN** `test.each([1])("x", () => {})` is written inside a template string and inside a comment
- **THEN** there is no test entry for either

#### Scenario: Line inside a table test
- **WHEN** `groot at` gets a line in the table or in the callback of a `test.each` call, or `groot grep` finds a hit there
- **THEN** the answer names `test.each("<title>")` with the range of the call

### Requirement: Note on tests that may be missing
When the server gives no ranges for a possible test call, the outline SHALL end with `(tests may be missing, see lines <a>, <b>: the language server gave no ranges for them)`, with at most 10 lines named. `--exports` SHALL NOT print it.

#### Scenario: Server without ranges
- **WHEN** a file has a possible `test.each` call on line 2 and the server does not support ranges of a position, or its request fails
- **THEN** the outline lists the other symbols and ends with `(tests may be missing, see line 2: the language server gave no ranges for them)`

### Requirement: Function values with a long parameter list
A `const`, `let` or `var` (and a class member assigned with `=`) whose value is a function expression or an arrow function SHALL be labelled `function` (a member: `method`) whatever the shape of its parameter list: brackets nested to any depth (`({ a }: { onDone: (() => void) | undefined }) =>`), type parameters, a return type, `async`, and a list that spans up to 80 lines. A value that is not a function (an object, a call, a parenthesised expression not followed by `=>`) SHALL keep its keyword label. A key of an object literal (`run: () => 1`) stays a property. Both TS engines SHALL give the same labels.

#### Scenario: Arrow component with typed, destructured props
- **WHEN** a TSX file declares `const Row = ({ item, onDone }: { item: Item; onDone: (() => void) | undefined }) => { const t = useT(); const n = 1; function press() {} return <View onLayout={() => {}} />; }` with the parameter list split over 25 lines
- **THEN** the outline lists `function Row` with `const t` and `function press` under it, and no entry for `item`, `onDone`, `n` or the JSX arrow, on both TS engines

#### Scenario: Not a function
- **WHEN** a file declares `const a = (b + c) * 2`, `const o = { run: () => 1 }` and `const r = make(() => 1)`
- **THEN** `a`, `o` and `r` are labelled `const`

### Requirement: Brackets inside literals of a declaration
When groot reads a signature, the value of a variable or the head of an interface, brackets and quotes inside strings, template strings, comments and regex literals SHALL NOT count. The members that a server lists from a type literal in the head of an interface SHALL NOT be members of the interface. A `/` that divides SHALL NOT start a regex literal. A comment that ends on the declaration's line before it SHALL NOT be read as part of it.

#### Scenario: Regex as a default value
- **WHEN** `groot def parse --no-body` runs on `export default function parse(re = /[(]/, n = 1) {` with a body of 3 lines
- **THEN** only that line is printed as the signature

#### Scenario: Function value with a regex
- **WHEN** a file has `const after = (sep = /['"]/, b = 2) => { return b; }`
- **THEN** `outline` labels it `function`

#### Scenario: Interface head with a string
- **WHEN** a file has `interface Foo<T = "{">`, on the next line `extends Bar<{ a: T }> {`, and then the property `x`
- **THEN** `outline` lists the property `x` of `Foo` and not `a`, on both engines

#### Scenario: A comment before the declaration on its line
- **WHEN** a line is `*/ export function f(a) {`, or `/** Foo's options */ export interface Foo {`
- **THEN** `def f --no-body` prints that line only, and `outline` lists every member of `Foo`

#### Scenario: Division
- **WHEN** a parameter list has `(a = b / 2, c = d / 4) => {` or `(a = i++ / 2, b = g(c / 4)) => {`
- **THEN** it is read to its closing bracket

### Requirement: Range and name of a test call
The range of a test entry SHALL be the whole call, as the language server gives it. Its name SHALL come from the source, on one line: `<callee>(<title>)`, the title cut at 300 characters with `…`, and `<callee>()` for a hook.

#### Scenario: Range of the call
- **WHEN** a test has its title and its callback on lines of their own
- **THEN** the range starts at the line of `test(` and ends at the line of its `)`

### Requirement: Calls that are no test
A call SHALL NOT be a test entry when it is a member of another value (`regex.test("x")`), has another method after the runner's name (`test.use(…)`, `test.extend(…)`, `describe.configure(…)`), has no title (`test(() => {})`), or gives a reason in place of a body (`test.skip(isMobile, "reason")`).

#### Scenario: Members and other methods
- **WHEN** a file holds `/re/.test("x")`, `obj.it("x", () => {})`, `test.use({ a: 1 })`, `const t = test.extend({})`, `describe.configure({ mode: "serial" })`, `test(() => {})` and `test.skip(isMobile, "reason")`
- **THEN** none of them is an entry

#### Scenario: Text
- **WHEN** `test("x", check)` stands in a string, a template string, a comment or JSX text
- **THEN** there is no entry

### Requirement: Own names that look like a test runner
A name that is declared around the call or is a parameter of a function or method around it (`const context = (id) => …`, `(it) => it("x")`) is no test runner: its calls SHALL be entries only with a literal title and a function written in the call. The same holds for a name from a module that is no known runner outside test files, and in every file for `xit`, `fit` and the like. `<base>.extend(…)` makes a runner.

#### Scenario: Helper with a runner's name
- **WHEN** a file declares `const context = (id: string, name: string) => …` and calls `context("c-1", "home")`, or holds `names.map((it) => it("x"))`
- **THEN** there is no entry for these calls

#### Scenario: Predicate with a runner's name in a source file
- **WHEN** a source file holds `function filter<T>(xs: T[], test: Pred<T>) { return xs.filter((x, i) => test(x, i)); }`, a method with a parameter `test`, or `for (const [name, test] of checks) { test(name, ctx); }`
- **THEN** there is no entry

#### Scenario: Own wrapper of a runner
- **WHEN** a file declares `function test(name: string, run: () => void)` and calls `test("works", () => {…})`
- **THEN** the call is an entry `test("works")`

#### Scenario: Extended runner
- **WHEN** a file declares `const test = base.extend({…})` and calls `test("opens", check)`
- **THEN** the call is an entry `test("opens")`

### Requirement: Where a declared runner name holds
A declaration of a runner's name SHALL count only in the part of the file where it holds, and only when the server's ranges show it as code: a comment `// let it crash` declares nothing.

#### Scenario: A word in a comment, a local of one test
- **WHEN** a file with global runners holds `// let it crash`, or `const test = make()` inside one test body
- **THEN** every other `it("x", check)` and `test("y", check)` of the file is an entry

### Requirement: Source in build folders
In a git work tree, a TS or JS file that git keeps under a folder named `dist`, `build` or `coverage` SHALL be one of:
- **source**, when the nearest project config, or one it references, includes it: like any other source file, for every command.
- **output**, when it lies in the `outDir` or `declarationDir` of any `tsconfig*.json` of a project folder, also when it is included: left out with no note.
- **unknown**, otherwise: left out, and an answer about a name that it holds says so.

#### Scenario: Tracked source
- **WHEN** `src/build/plan.ts` is tracked and the tsconfig includes `src`
- **THEN** it is source

#### Scenario: Committed output
- **WHEN** `dist/base.js` and `dist/base.d.ts` are committed, and the tsconfig has `outDir: "dist"` and no `include`
- **THEN** they are output: `groot def base` prints one match and no note

#### Scenario: Script in no config
- **WHEN** `build/gen.js` is tracked and the tsconfig includes only `src`
- **THEN** it is unknown

### Requirement: Limits of the build folder rule
A config without `exclude` SHALL leave out its own `outDir` and `declarationDir`, as in TypeScript. Settings that a config takes over through a relative `extends` SHALL count, with paths of the folder they are written in; when a config or one it extends cannot be read, it SHALL count as including the file. `node_modules` and `.git` SHALL always be left out. Without git, files under `dist`, `build` and `coverage` SHALL be left out by name.

#### Scenario: Committed dependencies
- **WHEN** `node_modules` is committed
- **THEN** none of its files is source

#### Scenario: Output folder in an extended config
- **WHEN** `p/tsconfig.json` extends `../base.json`, which has `outDir: "${configDir}/dist"`, and `p/dist/a.d.ts` is committed
- **THEN** it is output

### Requirement: tsgo as an engine
The `tsgo` engine SHALL run `tsc --lsp --stdio`, answer `workspace/configuration` with no settings, and ask for the pull-diagnostics readiness strategy. Its diagnostics SHALL come from one standard pull per file, with no scan of the root and no second pull: the server starts after the edits of the agent. It SHALL NOT use `typescript.tsserverRequest`. All TS tools SHALL give correct answers with it; their text may differ from ts-ls and is locked by its own golden files.

#### Scenario: Tools on a TS 7 fixture
- **WHEN** definition, hover, references, diagnostics and rename are called on the TS 7 copies of the single and monorepo fixtures
- **THEN** every call succeeds and matches its tsgo golden file, on Bun and on Node

#### Scenario: Dependency edited just before the command
- **WHEN** a file imported by a requested file is edited on disk and `groot check` runs at once, and again after the edit is undone
- **THEN** the first result lists the new error and the second is clean

#### Scenario: Large root
- **WHEN** the root has more than 5000 source files
- **THEN** one diagnostics pull is sent for the file, as in a small root

### Requirement: Values that only hold a type
For an implementation target that is a value with a type annotation on its line (`name: <type> =`), the TS provider SHALL say that it is no implementation of the asked name when the name stands in the annotation only inside another type: in `[]` (`Tool[]`, `readonly Tool[]`), in type arguments (`Record<string, Tool>`, except `Readonly<Tool>` and `Required<Tool>`), in the round brackets of a function type, or in curly brackets. The name itself, with type arguments or a namespace, and as a part of a union or an intersection, also in round brackets of its own (`(Tool & X) | null`), is an implementation. An array literal without an annotation of the name itself SHALL be no implementation, except in a function whose return type is the name itself.

#### Scenario: Annotations
- **WHEN** targets are the values of `const a: Tool = {`, `const b: Tool | null = {`, `const c: Tool[] = [`, `const d: Record<string, Tool> = {`, `const e: (t: Tool) => void = () => {` and `return [`
- **THEN** the first two are implementations of `Tool`, the others are not

### Requirement: No install of types
No engine SHALL install type packages: groot SHALL turn off the automatic type acquisition of tsgo, typescript-language-server and vtsls. No command SHALL start `npm` or use the network.

#### Scenario: Test file whose types are not installed
- **WHEN** a test file outside `tsconfig.json` imports `bun:test`, no types are installed, and `refs`, `rename`, `check`, `outline` or `def` runs, on tsgo or typescript-language-server
- **THEN** no `npm` process is started, and the same command gives the same answer each time

### Requirement: Types of files outside every loaded config
Before the server opens a file that its nearest `tsconfig.json` or `jsconfig.json` leaves out (also through `references`), groot SHALL give the server the types of that file. Nothing SHALL be written to the disk.
- **A test config owns the file** (see diagnostics "Test files owned by a test config"): tsgo SHALL read the file in the project of that config, with its types, options and `paths`, and the other files of that config SHALL be searched without being opened. typescript-language-server and vtsls SHALL know the `types` of that config, looked up in its `typeRoots` too.
- **No config owns the file:** the installed types of Node and Bun, and for a test file also those of Jest, Mocha, Jasmine and the Vitest globals, SHALL be known in it. They are looked up from the nearest folder with a `package.json`, as the file's own imports are.
- Types that are not installed SHALL be skipped with no error in the answer.

#### Scenario: Unlinked test config
- **WHEN** `tsconfig.test.json` holds the types of a runner and owns `src/model.test.ts`, which `tsconfig.json` excludes, and a property is used in `expect(…).toEqual({ state: "b" })` and in a `test.each<[string, Partial<Item>]>` table
- **THEN** `refs` lists and `rename` edits each of these places, on tsgo and typescript-language-server

#### Scenario: One test config per package
- **WHEN** two packages of a monorepo each have an unlinked test config with other types
- **THEN** a rename of a property of one package that both use in tests edits all places

#### Scenario: Two test configs of one name in one package
- **WHEN** two folders of one package each have an unlinked `tsconfig.test.json` with other types
- **THEN** `rename` edits the places inside `expect(…)` in the tests of both

#### Scenario: Test in a folder that starts with a dot
- **WHEN** a test config includes `**/*.test.ts`, which leaves out `.book/x.test.ts`, and that file uses the property
- **THEN** the file is opened itself, and `rename` edits its places

#### Scenario: Paths of the test config on tsgo
- **WHEN** a test imports the source through a `paths` key that only the test config has
- **THEN** `refs` lists the uses in that test

#### Scenario: Source file that no test imports
- **WHEN** `src/other.ts` uses the property and no test imports that file
- **THEN** `refs` and `rename` have its places too, on tsgo and typescript-language-server

#### Scenario: More test files than can stay open
- **WHEN** a test config owns more test files with the name than the open-file limit, on tsgo
- **THEN** `refs` lists all of them with no `not searched` line, and `rename` writes them all

#### Scenario: Move of a file that tsconfig.json lists
- **WHEN** `mv` moves a file that `tsconfig.json` lists in `files`, and an unlinked test config is there
- **THEN** only that path changes in `tsconfig.json`

#### Scenario: No test config
- **WHEN** no config owns the test file, and the types of the runner are installed in its package or in a folder above
- **THEN** `rename` edits the places inside `expect(…)`, and `check` reports no missing module

#### Scenario: JavaScript project without a config
- **WHEN** a project has only `.js` files and a `package.json`, and the types of the runner are installed
- **THEN** `refs` of a property lists the places inside `expect(…).toEqual({…})`

### Requirement: Note on settings that the server lacks
When an open file that no loaded config owns imports an existing file through a `paths` key or the `baseUrl` of its test config (else of its nearest config), no installed package has that name, and the file has more mentions of the symbol than the answer has places, the answer of `refs`, `brief`, `impl` and a dry `rename` SHALL have one line: `(the language server did not load <config>, whose `paths` or `baseUrl` are used in <files>; uses there may be missing)`. A real `rename` SHALL then be refused, with nothing written: `rename not started, nothing written: the language server did not load <config>, whose `paths` or `baseUrl` are used in <files>, so uses of "<name>" there may be missed. Use --dry-run for the edits known now and change the rest by hand`. `mv` SHALL do the same, with `move` in the text, when such a file imports the moved file by a path that is not relative and the edit does not change that import. A file that the config of a folder above holds is not such a file: the server loads that config. An import counts as loaded, with no line and no refusal, when the server resolves it to the file that the config names (a file of the project imports this one, so the server has the settings). It does not count when the server finds nothing or another file, or when a `package.json` above the file may name the module too (a `#` name with `imports`, or the package's own name): that may be the build output.

#### Scenario: Paths of the test config on typescript-language-server
- **WHEN** `tests/model.test.ts` imports `#app/model`, a key that only `tsconfig.test.json` has, and uses the property
- **THEN** `refs` ends with that line, which names `tsconfig.test.json` and `tests/model.test.ts`

#### Scenario: Real rename or move
- **WHEN** in that project a real `rename` of the property, or a real `mv` of `src/model.ts`, runs on typescript-language-server
- **THEN** nothing is written, the exit code is 1, and stderr names `tsconfig.test.json` and `tests/model.test.ts`

#### Scenario: Test config with a removed option
- **WHEN** `tsconfig.test.json` sets `baseUrl`, which TypeScript 7 removed, and a real `rename` runs with the default engine
- **THEN** the call ends on typescript-language-server: all places are written, or, when a test imports through that `baseUrl`, none

#### Scenario: File that the project imports
- **WHEN** `tools/used.ts` is outside `include`, imports `@/theme` through `paths` of `tsconfig.json`, and a file of the project imports `tools/used.ts`
- **THEN** a real `rename` and a real `mv` run and edit `tools/used.ts`

#### Scenario: Key that leads to another file
- **WHEN** `paths` maps `#app/*` to `src/*`, `imports` of `package.json` maps it to `dist/*`, and `tools/used.ts` outside `include` uses the symbol through `#app/theme`
- **THEN** a real `rename` is refused, with nothing written, and stderr names `tools/used.ts`

#### Scenario: All uses found
- **WHEN** another test imports the symbol by a relative path and something else through the key
- **THEN** the line does not name that test
