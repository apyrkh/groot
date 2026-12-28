# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Diagnostics on a TS 6 workspace
When tsgo serves a root whose workspace TypeScript is below 7 (or the root has none), `lsp_diagnostics`, and any tool whose answer holds diagnostics, SHALL NOT use tsgo. It SHALL use a separate `typescript-language-server` server for that root with the TypeScript chosen by the TypeScript resolution rule. That server SHALL start at the first such call of a command and open only the files those calls need. When the engine that serves the root is not tsgo, or the workspace TypeScript is 7 or later, the serving server SHALL answer diagnostics as today and no second server SHALL start.

#### Scenario: Error only TS 7 reports
- **WHEN** a file of a TS 6 workspace has code that TS 7 reports as an error and TS 6 does not, and the agent calls `lsp_diagnostics` on it
- **THEN** the answer has no error for it

#### Scenario: Diagnostics server starts lazily
- **WHEN** the agent calls `lsp_references` and `lsp_rename` on a TS 6 workspace and never `lsp_diagnostics`
- **THEN** only the tsgo server runs for that root

#### Scenario: TS 7 workspace
- **WHEN** the agent calls `lsp_diagnostics` on a workspace with `typescript@7`
- **THEN** tsgo answers and no second server starts

## REMOVED Requirements

### Requirement: Status name and detail
**Reason**: The detail was printed only in the line of a running server, which `groot status` does not have.
**Migration**: server-status "Found language servers" gives the name, the version and the source of each engine; "Locate the engines without starting them" says how they are found.

### Requirement: tsgo engine
**Reason**: The scan of the root told a running server of later edits. A server now starts after the edits.
**Migration**: See "tsgo as an engine", which keeps the rest.
