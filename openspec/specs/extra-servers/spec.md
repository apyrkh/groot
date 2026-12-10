# extra-servers Specification

## Purpose
Asks known extra servers next to the language server for `def` and `hover` at a place, so that `styles.card` in a TSX file leads to its CSS rule, with every answer shown and labelled by its server, and with no cost or risk for the language server's answer.

## Requirements

### Requirement: Known extra servers
groot SHALL know a fixed list of extra servers, each one an entry in code with its name, the file extensions it is asked for, its binary, its arguments, the requests it is asked for and how to get it. The list SHALL have one entry: `cssmodules` (binary `cssmodules-language-server`, no arguments), for `.ts`, `.tsx`, `.js` and `.jsx` files, asked for `definition` and `hover`. An extra server is not a language: no file is served by it alone, and the commands on a file that no language provider claims SHALL answer as before. There SHALL be no config file for extra servers.

#### Scenario: A CSS file is still structure only
- **WHEN** `groot def card src/Card.module.css:2` runs with the server installed
- **THEN** the answer is the `not available for .css files` error, as before

### Requirement: Where an extra server is found
groot SHALL look for an extra server's binary in `node_modules/.bin` of the language server's root, then on PATH. It SHALL NOT bundle, install or download one. When the binary is in neither place, no answer SHALL change, no note SHALL be added and no time SHALL be spent beyond the lookup.

#### Scenario: Not installed
- **WHEN** `groot def card src/Card.tsx:9` runs in a project without `cssmodules-language-server`
- **THEN** the output is the same as without this change

### Requirement: When an extra server is asked
An extra server SHALL be asked only when all of these hold:
- the command is `def` (not `--type`, not `impl`) or `hover`, and the agent gave a file (`<name> <file>:<line>[:<col>]` or `<name> <file>`);
- the file's extension is one of the server's extensions;
- the file's text can have an answer of the server: for `cssmodules`, it has a string that ends in `.css`, `.scss`, `.sass`, `.less` or `.styl` (an import of a style file);
- the server declares the request in its capabilities (`definitionProvider`, `hoverProvider`);
- `GROOT_EXTRA_SERVERS` is not `off`.
`def <name>` without a file SHALL NOT ask an extra server (it has no symbol search to find a name). `refs`, `brief`, `rename`, `impl`, `check`, `outline`, `symbols`, `mv`, `at` and `grep` SHALL NOT ask or start an extra server. A call that does not ask an extra server SHALL NOT start one.

#### Scenario: A TS file with no style import
- **WHEN** `groot def run src/util.ts:3` runs and `src/util.ts` imports no style file
- **THEN** no extra server is started

#### Scenario: Name only
- **WHEN** `groot def Card` runs
- **THEN** no extra server is asked

#### Scenario: Request not declared
- **WHEN** an extra server does not declare `hoverProvider` and `groot hover card src/Card.tsx:9` runs
- **THEN** it gets no hover request and the answer is the language server's alone, with no note

### Requirement: Merged answers
The language server and the extra servers SHALL be asked in parallel. `def` SHALL list the places of all servers merged by place (file, line, column): the language server's places first in its order, then the new places of each extra server in list order. When places of more than one server are in the answer, each place line SHALL end with two spaces and the names of the servers that gave it, in brackets and comma-separated (`  [typescript]`, `  [cssmodules]`, `  [typescript, cssmodules]`); the language server's name is its language in lower case. `hover` SHALL print, when more than one server gave a text, each text under a line `[<server>]`, the language server first; the interface members of the language server's hover stay under its text. When only one server gave a place or a text, the output SHALL be the same as without extra servers: no label. No answer SHALL be hidden or picked.

#### Scenario: def at styles.card
- **WHEN** `groot def card src/Card.tsx:9` runs on `styles.card` with the server installed
- **THEN** the answer lists `src/env.d.ts:2:…  [typescript]` and `src/Card.module.css:2:1 (lines 2-5)  [cssmodules]` with the rule under it

#### Scenario: hover at styles.card
- **WHEN** `groot hover card src/Card.tsx:9` runs with the server installed
- **THEN** the answer has `[typescript]` with `string` under it, then `[cssmodules]` with the rule and its comment

#### Scenario: Only the language server answers
- **WHEN** `groot def Card src/App.tsx:6` runs and the extra server answers nothing for that place
- **THEN** the output has no label

### Requirement: Places in a CSS file
A `def` place of an extra server in a file that only a structure-only language reads SHALL be printed like any place: its source line, or with the body (the shell default) the enclosing rule or at-rule of groot's own parse of that file, as `<file>:<line>:<col> (lines <a>-<b>)` and its lines. A place in a file no structure provider reads (`.scss`, `.sass`, `.less`, `.styl`) SHALL print its source line. A language server's place SHALL print as it did without extra servers.

#### Scenario: A place in a .module.scss
- **WHEN** `groot def inner src/Box.tsx:4` runs and the extra server answers `Box.module.scss` line 4
- **THEN** the place and its source line are printed, with no rule body and no error

#### Scenario: Body of a CSS rule
- **WHEN** `groot def card src/Card.tsx:9` runs and the extra server answers `Card.module.css` line 2
- **THEN** the place line has `(lines 2-5)` and the four lines of the `.card` rule follow

### Requirement: Deadline and kill
An extra server SHALL have a deadline for its start (with its first open of the file) and one for each request. A server that misses a deadline SHALL be killed at once (no `shutdown` request) and its answer left out; the answer SHALL end with the note `(<server> did not answer in <n> s: its answer is not included)`. A server that fails (its binary exits, it crashes, it answers with an error) SHALL add the note `(<server> failed: <first line of the reason>; its answer is not included)`. The language server's answer SHALL be the same as without extra servers in both cases. The next call SHALL start a new process. A kill SHALL hit only the server the call holds. In a long-lived process, a server that misses the deadline 2 times in a row for a root SHALL not be asked again for that root until groot restarts: the second note SHALL say `(<server> did not answer in <n> s, 2 times in a row: its answer is not included, and groot does not ask it again until it restarts)`, and later calls SHALL get the language server's answer alone with no note. An extra server SHALL be outside the server budget: it SHALL never count for it and never stop a language server.

#### Scenario: A server that hangs
- **WHEN** an extra server never answers `definition`
- **THEN** `def` answers with the language server's places within the deadline plus a little, adds the `did not answer` note, and the process of the extra server is gone

#### Scenario: A server that always hangs, in the MCP server
- **WHEN** an extra server misses the deadline on calls 1 and 2 of one session
- **THEN** call 2 has the "not asked again" note, and calls 3 to 10 start no process and answer as without extra servers

#### Scenario: Server budget
- **WHEN** the server cap is 1 and the TypeScript server runs
- **THEN** starting the extra server stops no server and logs no "server cap exceeded"

#### Scenario: A server that exits at start
- **WHEN** an extra server's binary exits at once
- **THEN** `def` answers with the language server's places and the `failed` note, with no wait for a deadline

### Requirement: Ready after initialize
An extra server SHALL count as ready as soon as `initialize` returns: no readiness wait, no warming note, and the status of a long-lived core shows it `ready`.

#### Scenario: First call
- **WHEN** the first `def` at a place starts the extra server
- **THEN** its answer comes without a wait for progress or diagnostics, and no `still loading` note is added for it

### Requirement: Long-lived and one-shot use
In a long-lived core (no front end runs one), an extra server SHALL stay up between calls like a language server and stop after the same idle time. In the shell, it SHALL be started by the call that asks it and stopped when the call ends.

#### Scenario: Leftover processes
- **WHEN** a shell call that asked an extra server ends
- **THEN** no process of the extra server is left

### Requirement: Off switch
`GROOT_EXTRA_SERVERS=off` SHALL turn every extra server off: none is looked up, started or asked, and `groot status` says they are off. Any other value SHALL leave them on.

#### Scenario: Off
- **WHEN** `GROOT_EXTRA_SERVERS=off groot def card src/Card.tsx:9` runs with the server installed
- **THEN** the output is the language server's answer alone

### Requirement: Status of extra servers
`groot status` SHALL list each extra server after the structure-only languages: a line `<Label> (extra server: <commands> at a place)` (for `cssmodules`: `CSS Modules (extra server: def and hover at a place)`), or `<Label> (extra server, off: GROOT_EXTRA_SERVERS=off)` when off; then one line for its binary in the found-engine form: `  <binary>  found · <source> · <path>`, or `  <binary>  not found · checked node_modules/.bin, PATH · get it: <command>`.

#### Scenario: Not installed
- **WHEN** `groot status` runs in a project without the server
- **THEN** the output has `CSS Modules (extra server: def and hover at a place)` and `  cssmodules-language-server  not found · checked node_modules/.bin, PATH · get it: npm i -D cssmodules-language-server`
