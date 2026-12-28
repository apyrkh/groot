# Design

## Context

See proposal.md for the why. The server finds the project of a file by the nearest `tsconfig.json` and the configs that it links in `references`. All other files are in one "inferred" project per root, on both engines.

## Goals / Non-Goals

**Goals:** the real types for files outside every loaded config; the same answer each time; no network; no write to the disk.

**Non-Goals:** `paths` and compiler options for files that no config owns; fewer opened test files (the groups of `openDependents` stay as they are); limits of TypeScript's own rename.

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
   - tsserver does not read configs from open documents. There groot opens the test config as an external project, as `check` already does.
2. **No config owns the file: a types document.** `<package>/node_modules/.groot/types.d.ts` is open in the server and never on the disk. It names the types of Node and Bun, and for a test file those of the runners. It joins the one inferred project. `<package>` is the nearest folder with a `package.json`, so names resolve as they do for the file, also with pnpm and hoisted packages. A name that is not installed is skipped by the server.
3. **The step runs before each open, in one hook of the engine** (`EngineSetup.beforeOpen`). So it holds for every command, `check` and `outline` too, not only for the search of dependents. The core knows only "documents beside".
4. **Only for a file that its own project leaves out.** All other files cost one look at their config.
5. **Automatic install is off by the setting of each engine**: tsgo `js/ts.tsserver.automaticTypeAcquisition.enabled: false`, ts-ls `disableAutomaticTypingAcquisition: true`, vtsls `typescript.disableAutomaticTypeAcquisition: true`.

## Decisions without the user

- A test config that takes over its `include` through `extends` now counts too, when all configs it extends can be read.
- `not checked` stays for ts-ls when the project's TypeScript cannot read the test config.

## Risks

- A test config with an option that TypeScript 7 removed is now loaded by tsgo, so groot switches to ts-ls for that call. That is the rule for every loaded config.
- The link makes the server report "must have setting composite" for `tsconfig.json`. groot does not print the diagnostics of configs.
