# Proposal

## Why

Many projects keep their tests in a config that `tsconfig.json` does not link (`tsconfig.test.json`), or in no config. The TypeScript server puts such files in a project without types. `expect(…)` and `test.each<…>` are then `any`, and the property names in their arguments are no references: `rename` and `refs` miss them and say nothing, and `check` prints false errors.

The server then runs `npm install` for types in the background. So groot uses the network, writes to a cache folder of the user, and the same command gives another answer when the install ends sooner: one rename gave 351 or 368 edits.

## What Changes

- groot never starts npm and never uses the network, on every engine.
- A test file that a test config owns is read with that config on tsgo: its types, options and paths. On typescript-language-server it gets the types of that config, and a line says when its `paths` or `baseUrl` would be needed too; a real rename or move that would miss uses there is refused. `refs`, `rename`, `brief` and `impl` find the uses there.
- On tsgo, more test files than the open-file limit are searched in full when a test config owns them. Before, such a rename was refused.
- `check` on tsgo checks such a file. Before, the answer was `not checked`.
- A file that no config owns gets the installed types of Node, Bun and the test runners, from its nearest package.
- Nothing is written to the disk. When no types are installed, the answer is as before, and it is the same each time.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts-provider`: no automatic install of types; types for files outside every loaded config.
- `diagnostics`: tsgo checks the files of a test config.
- `lsp-lifecycle`: an engine can prepare the server before a document opens.
- `tool-core`: a run whose engine was switched does not write.

## Impact

`src/providers/ts` (engines, test configs, one new module), `src/lsp/server-handle.ts` (the call before an open), `src/providers/types.ts` (the hook), `src/core/tool-core.ts` (no write after a switch), `rename` and `mv` (the refusal). No new command, option or dependency.
