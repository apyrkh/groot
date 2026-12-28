# read-tools Specification

## Purpose
The three read-only code intelligence tools: where a symbol is defined, what it is, and where it is used. Output is compact plain text.

## Requirements

### Requirement: Common input and notes
`def`, `hover` and `refs` SHALL take `file`, `line`, `symbol` and `column` as in the position-resolution spec. Resolution notes (`(resolved at line N)`, `(N more on line: cols ...)`) SHALL be printed on their own line after the answer. A resolution error SHALL be returned as `isError: true`. When the server was not ready at its cap, the answer SHALL end with the warming note and SHALL NOT be a silent empty answer.

#### Scenario: Drifted line
- **WHEN** the symbol is two lines away from the given line
- **THEN** the answer is correct and ends with `(resolved at line N)`

#### Scenario: Symbol not found
- **WHEN** the symbol is not within 3 lines
- **THEN** the result is an error that suggests `groot symbols <symbol>` and ends with the line text, and the tool does not query the server

#### Scenario: Warming
- **WHEN** readiness hits its cap
- **THEN** the answer ends with the warming note of tool-core

### Requirement: def output
`def` SHALL print `<symbol> → <path>:<line>:<col>` and, on the next line, the trimmed source line of the definition (at most 120 characters). For `kind` `definition` and `type` without `body`, a shown target whose file has a symbol at the target (the symbol rule of `body` below) SHALL get ` (lines <a>-<b>)` at the end of its arrow line, and its signature: the source lines from the target line on, until the round brackets opened on those lines (outside strings and comments) are closed, at most 10 lines, each trimmed and cut at 120 characters, with a last line `  …` when the brackets are still open after 10 lines. A target without a symbol keeps the one source line. Paths are relative to the workspace root; a path outside the root is printed absolute. Several definitions SHALL be listed, at most 5 per page, followed by `+N more → --offset <next>`. No result SHALL print `no definition found for <symbol> at <line>:<col>`.

`def` SHALL take an optional boolean `body` (default false). With `body: true`:

- The body target is the shown target whose symbol has the most lines; ties go to the first. A target's symbol is the deepest `textDocument/documentSymbol` entry of the target file (any depth) whose `selectionRange` holds the target position. The target file SHALL be synced without a second readiness wait.
- When the symbol at a one-line target has same-name, same-kind siblings (an overload signature that the server lists beside the implementation), the largest of them (the implementation) is the target's symbol.
- The body target's arrow line SHALL end with ` (lines <a>-<b>)`, the symbol's `range`, and its position SHALL be that of the symbol whose lines are shown (the implementation's name for an overload signature). Its source line SHALL be replaced by the lines of that range, each indented two spaces, with no line numbers, each cut at 200 characters with `…`.
- A body of at most 80 lines SHALL be printed whole. A longer body SHALL print its first 60 lines, and the next line SHALL be `  +<K> more lines → read lines <a>-<b>` for the lines not shown, with ` or groot outline` added when the symbol has members. So a cut always hides more than 20 lines. `brief --body` prints bodies by the same rule. `groot at` prints a body of at most 80 lines whole by this rule, and a window instead of a cut for a longer one (see shell-command "Symbol around a line").
- The other targets SHALL keep the two-line form.
- When no shown target has a symbol, the answer SHALL be the one without `body`, followed by `(no body: the server has no symbol at the definition)`. A target outside the workspace files (a non-file URI) SHALL get `(no body: library source)` instead.

`body` SHALL apply to every `kind`.

#### Scenario: Single definition
- **WHEN** the symbol is imported from another file
- **THEN** the output is the arrow line with `(lines a-b)` and the signature line of the declaration

#### Scenario: Multi-line signature
- **WHEN** `groot def drawShots --no-body` runs and `export const drawShots = (` opens a parameter list on line 3 that closes on line 7 with `): void => {`, and the body ends on line 10
- **THEN** the arrow line is `drawShots → a.ts:3:14 (lines 3-10)` and lines 3 to 7 follow, each indented two spaces

#### Scenario: One-line declaration
- **WHEN** `groot def LIMIT --no-body` runs on `export const LIMIT = 42;` on line 19
- **THEN** the output is `LIMIT → a.ts:19:14 (lines 19-19)` and `  export const LIMIT = 42;`

#### Scenario: Cross-package definition
- **WHEN** the symbol comes from another package of the monorepo
- **THEN** the path is relative to the monorepo root

#### Scenario: No definition
- **WHEN** the server returns no location
- **THEN** the output is the `no definition found` line

#### Scenario: Body of a function
- **WHEN** `body` is true and the definition is a 12-line function declared as an arrow function in a const
- **THEN** the arrow line ends with `(lines a-b)` for the whole declaration, and the 12 lines follow, indented two spaces

#### Scenario: Body over the cap
- **WHEN** `body` is true and the definition is a class of 500 lines
- **THEN** 60 lines are printed, then `+440 more lines → read lines <a>-<b> or groot outline`

#### Scenario: Body a little over 60 lines
- **WHEN** `body` is true and the definition is a function of 65 lines
- **THEN** all 65 lines are printed and there is no cut line

#### Scenario: Body just over the soft cap
- **WHEN** `body` is true and the definition is a function of 81 lines
- **THEN** 60 lines are printed, then `+21 more lines → read lines <a>-<b>`

#### Scenario: Overloads
- **WHEN** `body` is true and the server returns an overload signature and the implementation as targets
- **THEN** the body is that of the implementation, and the signature target keeps its one-line form

#### Scenario: Overload signature only
- **WHEN** `body` is true and the server returns only the matching overload signature, and the implementation follows it in the file
- **THEN** the arrow line gives the implementation's position and `(lines a-b)` of the implementation, and its lines follow

#### Scenario: No symbol at the target
- **WHEN** `body` is true and the target file has no document symbol at the target
- **THEN** the answer is the plain one, followed by `(no body: the server has no symbol at the definition)`

#### Scenario: Body off by default
- **WHEN** `body` is not given
- **THEN** no body is printed: each shown target with a symbol has its arrow line with `(lines a-b)` and its signature lines, and the other targets keep the two-line form

### Requirement: def kind
`def` SHALL take an optional `kind`: `definition` (default), `type` or `implementation`. `definition` SHALL ask `textDocument/definition` and keep the output of the earlier requirement. `type` SHALL ask `textDocument/typeDefinition` and print the targets in the same form. `implementation` SHALL open the dependent projects of the symbol first (as `refs` does), ask `textDocument/implementation` (again, up to 3 times, while the count changes; when the engine says it finds other projects' implementations only from a use site, also from the first use in each other loaded project, picked in path order), merge the answers, remove duplicates, sort by path and position, and print the header `<symbol>: N implementations` (`1 implementation`, plus ` (showing a-b)` when the page is not the whole list) followed by the same two-line targets. An optional integer `offset` (default 0) SHALL skip targets; a page is 5 targets for `definition` and `type` and 20 for `implementation`. When targets remain, the last line SHALL be `+K more → --offset <next>`. No result SHALL print `no type definition found for <symbol> at <line>:<col>` or `no implementations found for <symbol> at <line>:<col>`. When the server has no capability for the kind, the call SHALL fail with a one-line error: `this language server has no type definition support; use groot hover` or `this language server has no implementation support; use groot refs`.

#### Scenario: Type of a value
- **WHEN** `kind` is `type` on a variable declared with an interface type
- **THEN** the output points at the interface declaration

#### Scenario: Implementations in two packages
- **WHEN** `kind` is `implementation` on an interface in one package that classes in two other packages implement, and those packages have no open file
- **THEN** the output lists the classes of both packages

#### Scenario: Default kind unchanged
- **WHEN** `kind` is not given
- **THEN** the output is that of `definition`

#### Scenario: Paging
- **WHEN** there are more targets than a page
- **THEN** the last line is `+K more → --offset <next>` and a call with that `offset` lists the next targets

#### Scenario: No capability
- **WHEN** the server does not announce `typeDefinitionProvider` and `kind` is `type`
- **THEN** the result is the one-line error and the server is not asked

### Requirement: hover output
`hover` SHALL print the hover text as plain text: markdown code fences and blank lines removed. Text over 1,500 characters SHALL be cut, with a line that says how many characters were cut. An empty hover SHALL print `no hover info for <symbol> at <line>:<col>`.

When the server's type definition of the name is exactly one place, and the outline symbol there is an interface (by the same labels as `outline`) with members, the hover SHALL be followed by a line `<N> members of <Name>, <file>:<line>` (the interface's own members as the server lists them; `1 member` for one; the name, because the type of a function name is its return type); when the interface inherits (the provider's interface head: in TS an `extends` outside the type parameters), the line SHALL be `<N> own members of <Name> <head>, <file>:<line>`, where `<head>` is the text between the name and the `{` of the body (`extends ButtonProps, Themed`, `<T> extends Plain`) with white space made one space and cut at 100 characters with `…` (no space before a head that starts with `<`), also with no own member, so the agent knows that more members come from the types it names; inherited members are not listed. Type parameters alone (`interface Box<T> {`) are no head. Only members after the body's `{` count, as in `outline` (a server may list the members of a type literal in the head), then one line per member in source order: two spaces, its 1-based line, two spaces, and its declaration (its lines joined, at most 10) with runs of white space made one space, no space after `(` or `[` and none before `)` or `]`, a comma before `)` or `]` dropped, cut at 120 characters with `…`, and ` …` added when the declaration spans more than 10 lines. Members that share a line SHALL print that line once. At most 30 members SHALL be listed; a line `… <M> more members, from line <L>` SHALL follow when more are cut. This applies to any interface, whatever its name. Several type places, a type that is not an interface, a type in a file the server does not hold, and a failed or timed-out request SHALL leave the hover as it is. The members come before the notes.

#### Scenario: Signature and docs
- **WHEN** the symbol is a documented function
- **THEN** the first line is the signature without fences, followed by the docs

#### Scenario: Long hover
- **WHEN** the hover text is longer than 1,500 characters
- **THEN** the output is cut and ends with `(… N more chars cut)`

#### Scenario: A props interface
- **WHEN** `groot hover TodoListProps` runs on an interface with five members
- **THEN** the output is the hover (`interface TodoListProps` and its doc), then `5 members of TodoListProps, src/TodoList.tsx:10`, then five lines such as `  12  items: Todo[];`, the same on both TS engines

#### Scenario: A value of an interface type
- **WHEN** the hovered name is a parameter `props: TodoListProps`
- **THEN** the hover of the parameter is followed by the members of `TodoListProps`

#### Scenario: An interface that extends others
- **WHEN** the hovered name is `props: CardProps` and `interface CardProps extends Base, Themed<string> { title: string; }` spans three lines
- **THEN** the hover is followed by `1 own member of CardProps extends Base, Themed<string>, src/card.ts:3` and the `title` line, the same on both TS engines

#### Scenario: Not one interface
- **WHEN** the type of the name is an object type alias, an intersection, an array, or an interface merged with a value (several places)
- **THEN** the hover is printed as before, with no member lines

#### Scenario: Many members
- **WHEN** the interface has 34 members
- **THEN** 30 member lines are listed, then `… 4 more members, from line <L>`

### Requirement: refs output
`refs` SHALL print `<symbol>: <N> refs in <M> files`, plus ` (showing a-b)` when the page is not the whole list, then the references of the page grouped by file (sorted by path, then position). `limit` (integer, default 100, at most 200) and `offset` (integer, default 0) page the list. `includeDeclaration` defaults to false. groot SHALL ask the server with the declaration included and, when `includeDeclaration` is false, drop the locations that `textDocument/definition` returns for the same position, so the list is the same whether it is asked from the declaration, a use site or an import line. No result SHALL print `no references found for <symbol> at <line>:<col>`. An `offset` past the end SHALL say how many refs exist.

Each reference on the page SHALL carry its enclosing name: the deepest node of the file's `outline` tree (the same nodes `outline` builds, with the provider's labels and no locals of functions) whose range holds the reference, skipping nodes whose name is not a plain identifier (letters, digits, `_`, `$`, `#`). A reference on an import line (when the provider can tell import lines) SHALL have no name, and a file whose references on the page are all on import lines SHALL NOT be asked for symbols. When the name is declared more than once in that file's outline, it SHALL be qualified by its containers, joined with `.` (`Context.invoke`). A failed or slow symbols request SHALL leave the names of that file out and SHALL NOT fail the call.

`snippets` is a boolean with no default value. When it is not given, it is auto: snippets are on when the total reference count is 10 or fewer, and off when it is more. The total is used, not the page size, so every page of a long result has the same form.

- **Snippets on:** each file path is on its own line, followed by one line per reference: `<line>:<col>`, then `in <name>: ` when the reference has an enclosing name, then the trimmed source line, at most 100 characters.
- **Snippets off** (auto or `false`): one line per file: the path, two spaces, then runs. A run is a maximal sequence of the file's references (in position order) with the same enclosing name; it prints the name and a space when there is one, then its positions separated by one space. Runs are joined with ` · `. For example `src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39`.

When refs remain, a line SHALL say `+K more → --offset <next>`. When auto turned snippets off, the hint `--snippets for source lines` SHALL be printed: joined to the paging line as `+K more → --offset <next> · --snippets for source lines`, or on its own line when no refs remain. An explicit `snippets: false` SHALL NOT print this hint.

#### Scenario: Cross-package references
- **WHEN** the symbol is used in two other packages, including a spec project
- **THEN** all uses are listed and none is missing

#### Scenario: Same list from any position
- **WHEN** `refs` is called with default options from the declaration, from a use site, and from an import line of the same symbol
- **THEN** all three answers are equal, and none lists the declaration

#### Scenario: Truncation
- **WHEN** there are more refs than `limit`
- **THEN** the header shows the range, and the paging line gives the count left and the next offset

#### Scenario: Paging
- **WHEN** the call repeats with the printed `offset`
- **THEN** the next refs are listed, with no overlap

#### Scenario: Whole list on one page
- **WHEN** all refs fit in `limit`
- **THEN** the header has no `(showing a-b)` part

#### Scenario: Default page
- **WHEN** a symbol has 69 refs and `limit` is not given
- **THEN** all 69 are on one page

#### Scenario: Auto snippets on a short page
- **WHEN** `snippets` is not given and the total is 10 refs or fewer
- **THEN** every reference has its source line, and there is no snippets hint

#### Scenario: Auto snippets off on a long page
- **WHEN** `snippets` is not given, the list has 23 refs and `limit` is 20
- **THEN** each file is one line with its runs, and the last line is `+3 more → --offset 20 · --snippets for source lines`

#### Scenario: Auto off on a short last page
- **WHEN** `snippets` is not given, the total is 23 and the page is the last one (3 refs, `offset=20`)
- **THEN** the output uses the compact form and its last line is `--snippets for source lines`

#### Scenario: Auto off with the whole list on one page
- **WHEN** `snippets` is not given and the whole list has 15 refs on one page
- **THEN** the output uses the compact form and its last line is `--snippets for source lines`

#### Scenario: Snippets false
- **WHEN** `snippets` is `false` on a page of any size
- **THEN** the output uses the compact form with no snippets hint

#### Scenario: Snippets true
- **WHEN** `snippets` is `true` on a page of 30 refs
- **THEN** every reference has its source line

#### Scenario: Help shows auto
- **WHEN** `groot --help` is read
- **THEN** the `refs` line shows `--snippets` and `--no-snippets`, and neither is the default

#### Scenario: Enclosing names in the compact form
- **WHEN** a file imports the symbol on line 3 and uses it twice in function `run` and once in method `start` of class `App`
- **THEN** the file's line is `<path>  3:10 · run <pos> <pos> · start <pos>`

#### Scenario: Repeated name is qualified
- **WHEN** a reference is in method `invoke` of class `Context`, and the same file also declares `Command.invoke`
- **THEN** its run is named `Context.invoke`

#### Scenario: Anonymous callback
- **WHEN** a reference is inside a test callback that the server names `describe('x') callback`, at module level
- **THEN** the reference has no name

#### Scenario: Import-only file
- **WHEN** every reference of a file on the page is on an import line
- **THEN** the file gets no `documentSymbol` request and its positions have no name

### Requirement: Fresh results after outside edits
Another process may edit a file while a command runs. When a result of `def`, `refs` or `brief` lies in a workspace source file whose text on disk differs from the one groot gave the server, or, for a file that groot did not open, when a result range no longer covers one whole identifier on disk, the tool SHALL sync that file and query again in the same call.

#### Scenario: Target file edited by another tool
- **WHEN** a file groot never opened gets new lines at the top while the server runs, and `def` is called right after
- **THEN** the answer shows the new line of the definition

#### Scenario: Open target file edited
- **WHEN** a file that an earlier name of the command opened gets new lines at the top, and a later name is defined in it
- **THEN** the answer shows the new line of the definition

### Requirement: Text mentions in files no server reads
When the provider of the server names extensions of files that can use its code but that no server of groot reads (see ts-provider "Files that use TS code and no server reads"), `refs` SHALL scan those files of the root for the symbol name as a whole word (the same rule as the dependents step), with the file set of the text search (in a git work tree what git keeps; without the provider's ignored folders; up to the 8 MB file size limit of `groot grep`). When at least one line matches, the answer SHALL end with one note `(also <N> text mentions in <M> <exts> files, not checked)` (for one or two files, their paths instead of `<M> <exts> files`: `in src/App.vue`) before the warming note, where `N` counts lines, `M` counts files, `<exts>` are the extensions of those files in alphabetical order joined by `/`, and `mention`/`file` are singular for 1. When the walk limit cut the scan, the note SHALL say `at least <N>`. The note SHALL NOT list more than two files or claim that the mentions are references. Without matches, or without such extensions, nothing SHALL be printed and no extra scan SHALL run. Nor for a local: when the definition of the name is one place and the server's document symbols list it there (one symbol of that name on that line) directly in the body of a function, method or constructor and not as a member (property, field, method, constructor), no other file can use it, so there SHALL be no note (the symbols are asked only when the scan found a mention). A parameter (servers do not list one), a member of a local value and anything unsure keep the note.

#### Scenario: A component used in Astro pages
- **WHEN** `formatDate` is declared in `src/lib/date.ts`, used in `src/lib/feed.ts`, and named in 3 lines of 2 `.astro` files
- **THEN** `groot refs formatDate` lists the reference in `src/lib/feed.ts` and ends with `(also 3 text mentions in src/pages/a.astro, src/pages/b.astro, not checked)`

#### Scenario: A local
- **WHEN** `const today` is declared in the body of `clock()` and `.astro` files name `today`
- **THEN** `groot refs today` lists its references with no note; `rename` adds none either

#### Scenario: No such files
- **WHEN** the root has no `.astro`, `.vue`, `.svelte`, `.mdx` or `.html` file that holds the name
- **THEN** the output is unchanged

#### Scenario: Ignored folder
- **WHEN** the only `.html` file with the name is under a gitignored folder or under `dist`
- **THEN** no note is printed

### Requirement: Implementations without nameless object literals
`def` with `kind: implementation` SHALL leave out a target that the provider names a nameless object literal (see ts-provider "Nameless object literals"), before paging and counting, and SHALL add one note `(<n> object literals without a name left out)` (`1 object literal`) when it left any out. It SHALL also leave out, with no note, a target that the provider says is no implementation because its type only holds the name (see ts-provider "Values that only hold a type"). A target in a file it cannot read, or outside a `file:` URI, SHALL stay. When every target was left out, the answer SHALL be `no implementations found for <symbol> at <line>:<col>` with the note.

#### Scenario: A factory and a class
- **WHEN** `Store` is implemented by `class MemoryStore implements Store` and by `return { get, set }` in `makeStore(): Store`
- **THEN** `groot impl Store` prints `Store: 1 implementation`, the class, and `(1 object literal without a name left out)`

#### Scenario: A typed constant
- **WHEN** `export const nullStore: Store = { … }` implements `Store`
- **THEN** it stays in the list

#### Scenario: A method
- **WHEN** `groot impl Store.get` finds `get` in the class and in the `return { get() {…} }` of `makeStore`
- **THEN** it prints the class's `get` and `(1 object literal without a name left out)`

#### Scenario: Lists of the type
- **WHEN** a file has `const all: Store[] = []` and `function run(stores: Store[] = []) {}`
- **THEN** `groot impl Store` lists neither, and counts neither

### Requirement: Dependents before references (TS)
`refs` SHALL open one file per dependent project (see lifecycle) and wait for readiness before it queries. It SHALL repeat the query until two answers have the same count (at most 3 extra tries) when files were opened or the first answer was empty. When the first readiness wait hit its cap, or there is no identifier at the position, it SHALL skip this step and not wait again. Groups with a project config SHALL be picked before isolated files (see ts-provider). Open isolated files that use the name SHALL be touched before new files open, and new files SHALL open only while they and those files fit the open-file limit minus 2 (room for the call's own files), so no needed document is closed. When files that use the name lie in projects that are not loaded after the step (cut by the cap of 100 files or the open-file limit), the answer SHALL end with `not searched: <file> — N mentions` lines (at most 5, one per unloaded project; comments and strings count, so the word is "mentions") and one line with the rest count and the way on: `search these files as text`. Files that mention the name and have no result in loaded projects are not listed: on medium repos they are mostly comments or other symbols with the same name (measured on hono: 2 to 41 such files per query, all false alarms).

#### Scenario: Monorepo
- **WHEN** references are asked for a symbol of `core` on a cold server
- **THEN** the uses in `app-a`, `app-b` and the `app-b` test file are all returned

### Requirement: Non-file definition targets
When a definition target of `def` or `brief` is not a `file:` URI, the target SHALL be shown as its URI, with no source line. Tool code SHALL NOT know the URI scheme.

#### Scenario: Non-file URI
- **WHEN** an engine returns a non-file URI for a definition
- **THEN** the URI is shown as is, with no source line

### Requirement: Uses under another name
`refs` SHALL also find the uses of a symbol that a file exports under another name: `export { a as b }`, an import that is exported again under its local name, and in JavaScript `exports.b =`. Projects that use only the other name SHALL be loaded like projects that use the symbol's own name, also through several files that each give a new name. When every project is loaded already, no extra request SHALL be sent.

#### Scenario: Renamed export
- **WHEN** `a` has `export { innerName as publicName } from "./impl.js"`, `b` uses `publicName` and exports it as `third`, and `c` uses `third`
- **THEN** `groot refs innerName` lists the uses in `a`, `b` and `c`, on both engines

#### Scenario: Import exported again
- **WHEN** `a` has `import { deep as local } from "./impl.js"` and `export { local }`, and `b` uses `local`
- **THEN** `groot refs deep` lists the uses in `b`

### Requirement: Uses of a default export
`refs` SHALL also find the uses of a default export (`export default`, `export { a as default }`, `export { default as X }`, and in JavaScript `module.exports =`), whatever the local name is. Projects SHALL be loaded when one of their files names the module (see "Names of a module"). When a file exports the whole module as one object (`export * as ns`), projects that read a member `default` SHALL be loaded too.

#### Scenario: Default import in another package
- **WHEN** package `a` has `export default function makeWidget`, package `b` has `import build from "@m/a"` and calls `build(1)`, and `groot refs makeWidget` runs
- **THEN** the import and the call in `b` are listed, on both engines

#### Scenario: Default export through a path alias
- **WHEN** a tsconfig maps `@org/kit` to `libs/ui/src/index.ts`, no package has a name, and an app has `import anything from "@org/kit"`
- **THEN** `groot refs` of the default export of that file lists the uses in the app

#### Scenario: CommonJS without a project config
- **WHEN** `lib/widget.js` has `module.exports = makeWidget`, and `test/w.test.js` has `const mk = require("../lib/widget.js")` and calls `mk`
- **THEN** `groot refs makeWidget` lists both lines of the test file

#### Scenario: Default export through a namespace
- **WHEN** `a` has `export * as db from "./client"`, `b` has `export { db as store }` from `a`, and `c` calls `store.default()`
- **THEN** `groot refs` of the default export of `client.ts` lists the call in `c`

### Requirement: Names of a module
A string SHALL name a module when it is its package name or subpath, a path that leads to it (also the folder of a package, as in `require("..")`), a key of `imports` in its `package.json`, or a path by `paths` or `baseUrl` of a tsconfig. Any other path that ends in the file name SHALL count too, unless it starts with the name of another package.

#### Scenario: Key of imports
- **WHEN** `package.json` maps `#db` to `./src/client.ts` in `imports`, and a test project that is not loaded has `import open from "#db"`
- **THEN** `groot refs` of the default export of `client.ts` lists that import

#### Scenario: Same file name in many packages
- **WHEN** 200 packages import `@m/p7/utils`, and `groot refs` asks for the default export of `utils.ts` in `@m/p3`
- **THEN** these packages are not loaded, and there is no `not searched:` line

### Requirement: Implementations through other types
`impl` SHALL load projects by the rules of "Uses under another name". It SHALL also follow the types it finds: when an interface or class in the answer is implemented or extended in a project that is not loaded, that project SHALL be loaded and its implementations listed. With an engine that answers for one project at a time, it SHALL ask from a use in every loaded project that uses the type, in a file that is open.

#### Scenario: Interface in between
- **WHEN** `Shape` is in one package, `interface Sub extends Shape` in a second, `class Real implements Sub` in a third that does not name `Shape`, and `groot impl Shape` runs
- **THEN** both `Sub` and `Real` are listed, on both engines

#### Scenario: Many projects
- **WHEN** 12 projects each have a class that implements an interface of another project
- **THEN** `groot impl` lists 12 implementations, on both engines

### Requirement: Notes for an incomplete answer
When `refs`, `brief`, `impl`, or a `rename` or `mv` that is not refused, may miss something, the answer SHALL end with a note for each reason, in this order: the `not searched:` lines, the scan limit, unread files, files in a build folder, a failed request, the warming note. With no reason, no note SHALL be printed.

#### Scenario: Brief and impl past the project limit
- **WHEN** 230 packages use `sharedThing`, and `groot brief sharedThing <place>` or `groot impl` of an interface with as many users runs
- **THEN** the answer has the same `not searched:` lines and the same count of files left as `groot refs`

#### Scenario: Failed definition
- **WHEN** the definition request fails and the references request succeeds
- **THEN** `refs` prints its list with the note, and `brief` prints the note and not `no definition found`

#### Scenario: Unread file
- **WHEN** a source file has no read permission and `groot refs <name>` runs
- **THEN** the answer ends with a note that names the file

#### Scenario: Complete answer
- **WHEN** every project that uses the name is loaded and every file was read
- **THEN** the answer has no note

### Requirement: Texts of the notes
The notes SHALL be:
- `(the scan stopped after 50,000 files; uses in the rest may be missing)`
- `(could not read <paths>; uses there may be missing)`, at most 5 paths, then `+N more`
- `(<n> files under <folders> name "<name>" and were not searched: groot grep <name> <folders>)`, for unknown files in a build folder
- `(the language server gave no answer for <what>; the answer may be incomplete)`

#### Scenario: Two reasons
- **WHEN** a file cannot be read and `build/gen.js`, which is in no project config, holds the name
- **THEN** the answer ends with the note about the unread file, then the one about `build`

#### Scenario: Failed request of impl
- **WHEN** the references request, or an implementation request in another project, fails during `groot impl`
- **THEN** the answer ends with the last note, with `the references` or `the implementations in another project`

#### Scenario: Failed worktree request
- **WHEN** the request for the main checkout's copy fails in a linked worktree
- **THEN** `refs` ends with the last note, with `the main checkout`

### Requirement: Asked place moved during the command
When the file that has to be sent again is the asked one, and the text of the asked line is no longer at its line, the tool SHALL stop with `<path> changed while the command ran (run the command again)`: another symbol may be at the old place. A file deleted meanwhile SHALL NOT fail the call. `refs --tests` SHALL check for edited files before it looks for the tests.

#### Scenario: Asked file edited
- **WHEN** the asked file gets a new line at the top while `groot refs` runs, and a reference lies in it
- **THEN** the call fails with that error, and lists no uses of another symbol

#### Scenario: Open file deleted
- **WHEN** a file that groot opened for the search is deleted before the answer is printed
- **THEN** the references in the other files are listed
