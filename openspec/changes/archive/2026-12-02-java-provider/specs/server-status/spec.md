## MODIFIED Requirements

### Requirement: One line per server
After the header, there SHALL be one line per server known to the registry, sorted by root, then by language:

`<language>  <root>  <engine>[ · <detail>] · <state>[ · <rss>] · <n> open · <idle>`

- `language`: the provider id (`ts`).
- `root`: the server's root as an absolute path, with the home directory shown as `~`.
- `engine`: the engine's display name; `detail`: the engine's status detail, when it gives one.
- `state`: `ready`, `warming <N>s` (seconds since the server last became busy), `importing <N>s` (a server with the ready-signal strategy whose signal has not come; seconds since it started or restarted), `importing <M>m (stuck?)` (the same, at or past the provider's import ceiling; whole minutes), `starting`, `restarting`, or `failed`.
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

#### Scenario: Importing server
- **WHEN** a jdtls server started 45 seconds ago and has not sent its ready signal
- **THEN** its line is `java  ~/repo  jdtls · PATH · importing 45s · <rss> · 1 open · idle <N>s`, also when no document is open

#### Scenario: Stuck import
- **WHEN** a jdtls server started 6 minutes ago, has not sent its ready signal, and the provider's import ceiling is 5 minutes
- **THEN** its state is `importing 6m (stuck?)`

#### Scenario: RSS not available
- **WHEN** the process-tree RSS cannot be measured
- **THEN** the line shows `RSS ?` and the call still succeeds

#### Scenario: Two roots
- **WHEN** servers run for `/a` and `/b`
- **THEN** there are two server lines, `/a` first
