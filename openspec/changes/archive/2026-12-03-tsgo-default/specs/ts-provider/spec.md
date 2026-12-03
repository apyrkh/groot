## MODIFIED Requirements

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
- **THEN** the bundled TypeScript 7 runs as tsgo, and `groot_status` shows `tsgo · TS <version> (bundled)`

## ADDED Requirements

### Requirement: Diagnostics on a TS 6 workspace
When tsgo serves a root whose workspace TypeScript is below 7 (or the root has none), `lsp_diagnostics`, and any tool whose answer holds diagnostics, SHALL NOT use tsgo. It SHALL use a separate `typescript-language-server` server for that root with the TypeScript chosen by the TypeScript resolution rule. That server SHALL start at the first such call, open only the files those calls need, follow the idle timer and the server budget like any server, and be listed by `groot_status`. When the engine that serves the root is not tsgo, or the workspace TypeScript is 7 or later, the serving server SHALL answer diagnostics as today and no second server SHALL start.

#### Scenario: Error only TS 7 reports
- **WHEN** a file of a TS 6 workspace has code that TS 7 reports as an error and TS 6 does not, and the agent calls `lsp_diagnostics` on it
- **THEN** the answer has no error for it

#### Scenario: Diagnostics server starts lazily
- **WHEN** the agent calls `lsp_references` and `lsp_rename` on a TS 6 workspace and never `lsp_diagnostics`
- **THEN** only the tsgo server runs for that root

#### Scenario: TS 7 workspace
- **WHEN** the agent calls `lsp_diagnostics` on a workspace with `typescript@7`
- **THEN** tsgo answers and no second server starts
