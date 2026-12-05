## ADDED Requirements

### Requirement: Found language servers
The output of `groot_status` SHALL end with the language servers groot finds for the workspace root of the call, without starting any: the line `language servers for <root> (found, not started):` (the root with the home directory as `~`), then for each language that has engines which can say where they are (the TypeScript provider; not the frozen Python and Java providers) one line with its name, followed by one line per engine in the order groot tries them. When no provider can say, the line SHALL be `no language server is known for this project`. A call SHALL NOT start a server, open a document or reset an idle timer.

- Language line: `<Language>`, with ` (set: <NAME=value> …)` when `GROOT_TS_ENGINE` or `GROOT_TS_SERVER_PATH` is set (the environment settings of that provider).
- Found engine: `  <engine>  <role> · [<detail> · ]<source> · <path>`. `role` is `serves` for the first found engine of the language and `fallback` for the others. `detail` is the TypeScript version where known (`TS 7.0.2`, or `TS 6.0.3 (bundled)` for the TypeScript an engine would use). `source` is `project`, `project <folder>`, `PATH`, `bundled` or `env`. `path` is the file that starts, relative to the root when it lies below it, else absolute with the home directory as `~`.
- Missing engine: `  <engine>  not found · checked <place>, <place> … · get it: <command>`. The `get it` part is left out when an override variable caused the miss.
- The engine names, the places and the commands SHALL come from the engine, not from tool or core code.

#### Scenario: TypeScript 7 in the project
- **WHEN** the root has `typescript` 7.0.2 and `typescript-language-server` is only bundled
- **THEN** the block has the line `TypeScript`, then `  tsgo  serves · TS 7.0.2 · project · <path>` and `  typescript-language-server  fallback · TS 6.0.3 (bundled) · bundled · <path>`

#### Scenario: Engine not found
- **WHEN** `GROOT_TS_ENGINE=vtsls` is set and `vtsls` is in no place
- **THEN** the language line is `TypeScript (set: GROOT_TS_ENGINE=vtsls)` and the engine line is `  vtsls  not found · checked <places> · get it: npm i -D @vtsls/language-server`

#### Scenario: Wrong override
- **WHEN** `GROOT_TS_SERVER_PATH` names a file that does not exist
- **THEN** the engine line says `not found · checked GROOT_TS_SERVER_PATH=<path> (does not exist)` and has no `get it` part

### Requirement: One-shot header
In a process that serves one call (the shell), the header SHALL be `groot <version> · <runtime> <runtime version>` with no pid, and the output SHALL have no running-server line, no `no language servers running` line and no stopped line: there is no session to show. The found block SHALL follow the header.

#### Scenario: Shell call
- **WHEN** `groot status` runs in a shell
- **THEN** the first line is `groot 0.7.0 · node 24.11.0` and the second is the `language servers for …` line

## MODIFIED Requirements

### Requirement: No server line
When no server is known to the registry in a process that stays alive, the first line after the header SHALL be `no language servers running (one starts on the first call for a file)`. Stopped-server lines, if any, SHALL follow it.

#### Scenario: Fresh process
- **WHEN** `groot_status` is the first call of a session
- **THEN** the output is the header, the no-server line and the found block, and no server process is started

#### Scenario: All servers stopped
- **WHEN** the only server was stopped for idle time 12 minutes ago
- **THEN** the output is the header, the no-server line, one stopped line ending with `stopped 12m ago (idle)`, and the found block
