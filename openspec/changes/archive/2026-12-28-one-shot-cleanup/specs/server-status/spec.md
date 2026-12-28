# Spec Delta

## ADDED Requirements

### Requirement: Input of status
groot SHALL have a status operation in its core, reached by the `groot status` command, with no arguments. It SHALL NOT start a language server and SHALL NOT open a document.

#### Scenario: No arguments
- **WHEN** `groot status` runs with an argument
- **THEN** the result is a usage error, and no server process is started

## MODIFIED Requirements

### Requirement: Plain text locked by golden tests
The output SHALL come from a pure formatter and SHALL be plain text, never raw LSP JSON. Golden tests SHALL lock the shapes: found engines, a missing engine, and no known language server.

#### Scenario: Golden test
- **WHEN** the formatter gets a fixed status snapshot
- **THEN** its output matches the stored golden file byte for byte

### Requirement: Found language servers
The output of `groot status` SHALL end with the language servers groot finds for the workspace root of the call, without starting any: the line `language servers for <root> (found, not started):` (the root with the home directory as `~`), then for each language that has engines which can say where they are (the TypeScript provider) one line with its name, followed by one line per engine in the order groot tries them. After them, the structure-only languages SHALL follow (file-structure "Status of structure-only languages"), then the extra servers (extra-servers "Status of extra servers"). When no provider can say and no structure-only language or extra server is known, the line SHALL be `no language server is known for this project`. A call SHALL NOT start a server or open a document.

- Language line: `<Language>`, with ` (set: <NAME=value> …)` when `GROOT_TS_ENGINE` or `GROOT_TS_SERVER_PATH` is set (the environment settings of that provider).
- Found engine: `  <engine>  <role> · [<detail> · ]<source> · <path>`. `role` is `first` for the first found engine of the language and `fallback` for the others. `detail` is the TypeScript version where known (`TS 7.0.2`, or `TS 6.0.3 (bundled)` for the TypeScript an engine would use). `source` is `project`, `project <folder>`, `PATH`, `bundled` or `env`. `path` is the file that starts, relative to the root when it lies below it, else absolute with the home directory as `~`.
- Missing engine: `  <engine>  not found · checked <place>, <place> … · get it: <command>`. The `get it` part is left out when an override variable caused the miss.
- Search that threw: `  <engine>  not found · <reason>` (the first line of the error). When the list of a language's engines cannot be built, the language is still listed, with one line `  engines  not found · <reason>`; a structure-only language whose grammar search throws gets the same line under its id. A thrown error SHALL NOT drop a language or fail the status.
- The engine names, the places and the commands SHALL come from the engine, not from tool or core code.

#### Scenario: TypeScript 7 in the project
- **WHEN** the root has `typescript` 7.0.2 and `typescript-language-server` is only bundled
- **THEN** the block has the line `TypeScript`, then `  tsgo  first · TS 7.0.2 · project · <path>` and `  typescript-language-server  fallback · TS 6.0.3 (bundled) · bundled · <path>`

#### Scenario: Engine not found
- **WHEN** `GROOT_TS_ENGINE=vtsls` is set and `vtsls` is in no place
- **THEN** the language line is `TypeScript (set: GROOT_TS_ENGINE=vtsls)` and the engine line is `  vtsls  not found · checked <places> · get it: npm i -D @vtsls/language-server`

#### Scenario: Wrong override
- **WHEN** `GROOT_TS_SERVER_PATH` names a file that does not exist
- **THEN** the engine line says `not found · checked GROOT_TS_SERVER_PATH=<path> (does not exist)` and has no `get it` part

#### Scenario: Extra server installed
- **WHEN** the project has `node_modules/.bin/cssmodules-language-server`
- **THEN** the block ends with `CSS Modules (extra server: def and hover at a place)` and `  cssmodules-language-server  found · project · node_modules/.bin/cssmodules-language-server`

### Requirement: One-shot header
The first line SHALL be `groot <version> · <runtime> <runtime version>`, where the runtime is `bun` or `node`. The output SHALL say nothing about running servers: a command shows only what it can find. The found block SHALL follow the header.

#### Scenario: Shell call
- **WHEN** `groot status` runs in a shell
- **THEN** the first line has the form `groot <version> · node 24.11.0` and the second is the `language servers for …` line

## REMOVED Requirements

### Requirement: Header line
**Reason**: It described the header of a long-lived process, with a process id. No such process exists.
**Migration**: See "One-shot header".

### Requirement: No server line
**Reason**: Only a process that lives for hours needs it. groot ends after one command.
**Migration**: None. `groot status` never printed it.

### Requirement: Real engine
**Reason**: It checked the line of a running server, which `groot status` does not show.
**Migration**: None. Tests that prove which engine answered look at the started processes.

### Requirement: Engine that runs
**Reason**: `groot status` starts no server, so none runs.
**Migration**: See "Found language servers" for the engines and their order.

### Requirement: Stopped servers
**Reason**: Only a process that lives for hours needs it. groot ends after one command.
**Migration**: None. The list was always empty in a command.

### Requirement: Diagnostics server line
**Reason**: `groot status` starts no server, so there is no such line.
**Migration**: None. ts-provider "Diagnostics on a TS 6 workspace" describes that server.

### Requirement: One line per running server
**Reason**: `groot status` starts no server, so the list was always empty.
**Migration**: None.

### Requirement: Tool and input
**Reason**: Part of it held only for a long-lived process.
**Migration**: See "Input of status", which keeps the rest.
