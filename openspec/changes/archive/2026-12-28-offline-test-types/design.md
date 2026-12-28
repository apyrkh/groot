# Design

## Context

See proposal.md for the why. The server finds the project of a file by the nearest `tsconfig.json` and the configs that it links in `references`. All other files are in one "inferred" project per root, on both engines.

## Goals / Non-Goals

**Goals:** the real types for files outside every loaded config; the same answer each time; no network; no write to the disk.

**Non-Goals:** `paths` and compiler options for files that no config owns; limits of TypeScript's own rename.

## Probes

One rename in a small project: 7 right places in `src`, 5 more in `tests/`. `@types/bun` is installed, `tsconfig.test.json` owns the tests. tsgo 7.1.2, automatic install off.

| Way | Edits (12 is right) | False errors |
|---|---|---|
| nothing | 6 | 6 |
| in-memory document with `/// <reference types>` | 12 | 0 |
| setting `customConfigFileName: "tsconfig.test.json"` | 6 | 6 |
| in-memory `tsconfig.json` that links the test config | 12 | 0 |

- The link also gives 12 when the project is already loaded, when the test config references `tsconfig.json` back, and with `composite`.
- `customConfigFileName` is one name for the whole server, so it cannot serve a monorepo with several names, and it replaces `tsconfig.json`.

## Decisions

1. **A test config owns the file: the server loads that config.**
   - tsgo reads an open document before the disk, also for `tsconfig.json`. groot opens `tsconfig.json` with its own content plus a `references` entry for the test config. The server then finds the project by its normal rule. This brings the right types, options and `paths`.
   - The link stands before the last brace of the text. Every other place keeps its line and column, because tsgo edits `tsconfig.json` itself on a file move.
   - One config is linked for each file, and `readBeside` tells the core that the other files of that config need not be opened. So a project with more test files than the limit is searched in full, and its rename is no longer refused.
2. **tsserver gets the types only.** It does not read configs from open documents. Its external projects, which `check` uses, were tried for all commands and dropped: an external project takes the source files that its tests import, tsserver then drops the project of their `tsconfig.json`, and uses in files that no test imports were lost (50 of 55 and 47 of 48 edits in a real project). So there the types document of decision 3 holds the `types` and `typeRoots` of the test config, and `check` keeps its external project.
   - `paths` of the test config are not known there. When a file imports through such a key and holds mentions that the answer does not have, one line names the config and the file, and a real rename or move is refused (the rule of D12). The same holds for `baseUrl`.
3. **No config owns the file: a types document.** `<package>/node_modules/.groot/types.d.ts` is open in the server and never on the disk. It names the types of Node and Bun, and for a test file those of the runners. It joins the one inferred project. `<package>` is the nearest folder with a `package.json`, so names resolve as they do for the file, also with pnpm and hoisted packages. A name that is not installed is skipped by the server.
4. **The step runs before each open, in one hook of the engine** (`EngineSetup.beforeOpen`). So it holds for every command, `check` and `outline` too, not only for the search of dependents. The core knows only "documents beside".
5. **Only for a file that its own project leaves out.** All other files cost one look at their config.
6. **Automatic install is off by the setting of each engine**: tsgo `js/ts.tsserver.automaticTypeAcquisition.enabled: false`, ts-ls `disableAutomaticTypingAcquisition: true`, vtsls `typescript.disableAutomaticTypeAcquisition: true`.

## Decisions without the user

- A test config that takes over its `include` through `extends` now counts too, when all configs it extends can be read.
- `not checked` stays for ts-ls when the project's TypeScript cannot read the test config.
- The line about `paths` and `baseUrl` refuses a real rename, and a move when the file imports the moved file through them. The count is of mentions, as for files that were not searched, so a comment with the name can refuse a rename that is complete.
- A run whose engine was switched never writes: the call starts again on the new engine. Before, a real rename could write the few edits that it had after the switch (5 of 11).
- `composite` is not passed to the external project of `check`: without the references each import was a false `TS6307`.

## Risks

- A test config with an option that TypeScript 7 removed is now loaded by tsgo, so groot switches to ts-ls for that call. That is the rule for every loaded config. Tests hold it: a real rename is complete or refused.
- The link makes the server report "must have setting composite" for `tsconfig.json`. groot does not print the diagnostics of configs.
