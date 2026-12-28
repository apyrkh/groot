# Spec Delta

## ADDED Requirements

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
- **THEN** the text is the one of 0.14.0, with no note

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
