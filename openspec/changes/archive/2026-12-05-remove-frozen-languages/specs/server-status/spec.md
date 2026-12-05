## ADDED Requirements

### Requirement: One line per running server
After the header, there SHALL be one line per server known to the registry, sorted by root, then by language:

`<language>  <root>  <engine>[ · <detail>] · <state>[ · <rss>] · <n> open · <idle>`

- `language`: the provider id (`ts`).
- `root`: the server's root as an absolute path, with the home directory shown as `~`.
- `engine`: the engine's display name; `detail`: the engine's status detail, when it gives one.
- `state`: `ready`, `warming <N>s` (seconds since the server last became busy), `starting`, `restarting`, or `failed`.
- `rss`: the RSS of the server's process tree (the server and all its children), as `<N> MB` below 1 GB and `<N.N> GB` from 1 GB; `RSS ?` when it cannot be measured.
- `n open`: the number of documents groot has open in that server.
- `idle`: `idle <N>s` below one minute, `idle <N>m` from one minute, or `busy` while a call uses the server.

A server that is still starting SHALL show only language, root, engine and `starting`. Tool and core code SHALL NOT contain language names; the engine name and detail come from the engine.

#### Scenario: Ready TS server
- **WHEN** one TS server runs on `/Users/me/repo` with workspace TypeScript 6.0.3, is ready, uses 1.2 GB, has 14 open documents and was last used 2 minutes ago
- **THEN** its line is `ts  ~/repo  typescript-language-server · TS 6.0.3 (workspace) · ready · 1.2 GB · 14 open · idle 2m`

#### Scenario: Warming server
- **WHEN** a server became busy 3 seconds ago and has not finished loading
- **THEN** its state is `warming 3s`

#### Scenario: RSS not available
- **WHEN** the process-tree RSS cannot be measured
- **THEN** the line shows `RSS ?` and the call still succeeds

#### Scenario: Two roots
- **WHEN** servers run for `/a` and `/b`
- **THEN** there are two server lines, `/a` first

## MODIFIED Requirements

### Requirement: Found language servers
The output of `groot_status` SHALL end with the language servers groot finds for the workspace root of the call, without starting any: the line `language servers for <root> (found, not started):` (the root with the home directory as `~`), then for each language that has engines which can say where they are (the TypeScript provider) one line with its name, followed by one line per engine in the order groot tries them. After them, the structure-only languages SHALL follow (file-structure "Status of structure-only languages"). When no provider can say and no structure-only language is known, the line SHALL be `no language server is known for this project`. A call SHALL NOT start a server, open a document or reset an idle timer.

- Language line: `<Language>`, with ` (set: <NAME=value> …)` when `GROOT_TS_ENGINE` or `GROOT_TS_SERVER_PATH` is set (the environment settings of that provider).
- Found engine: `  <engine>  <role> · [<detail> · ]<source> · <path>`. `role` is `first` for the first found engine of the language and `fallback` for the others. `detail` is the TypeScript version where known (`TS 7.0.2`, or `TS 6.0.3 (bundled)` for the TypeScript an engine would use). `source` is `project`, `project <folder>`, `PATH`, `bundled` or `env`. `path` is the file that starts, relative to the root when it lies below it, else absolute with the home directory as `~`.
- Missing engine: `  <engine>  not found · checked <place>, <place> … · get it: <command>`. The `get it` part is left out when an override variable caused the miss.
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

## REMOVED Requirements

### Requirement: One line per server
**Reason**: Python and Java are removed by the owner's decision on 2026-12-05. The ready-signal strategy and the importing state served only Java; a MODIFIED block cannot drop scenarios, so the requirement is removed and added again as "One line per running server".
**Migration**: See "One line per running server": the same line without the `importing` state.
