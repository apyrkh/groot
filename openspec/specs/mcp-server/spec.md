# mcp-server Specification

## Purpose
The groot-mcp process speaks MCP over stdio, can be started with `bunx` or `npx`, and keeps stdout clean for the protocol. It is a second way to send a groot command line: one tool, `groot`, runs every command and returns the text of the shell command; `groot_status` shows the server's state.

## Requirements

### Requirement: Start from the package bin
The package SHALL expose a `groot-mcp` bin that starts the MCP stdio server under both Bun and Node.

#### Scenario: Started with npx
- **WHEN** the built package is started with `npx groot-mcp` (Node)
- **THEN** the server runs and answers MCP `initialize`

#### Scenario: Started with bunx
- **WHEN** the built package is started with `bunx groot-mcp` (Bun)
- **THEN** the server runs and answers MCP `initialize`

### Requirement: Stdout is reserved for MCP
The process SHALL write only MCP JSON-RPC messages to stdout. All logs and `console.*` output SHALL go to stderr.

#### Scenario: Full session
- **WHEN** a session runs initialize, list tools, and shutdown
- **THEN** every line on stdout is a valid JSON-RPC message

#### Scenario: Stray console call
- **WHEN** code calls `console.log`, `console.info` or `console.debug` after startup
- **THEN** the text goes to stderr and nothing reaches stdout

### Requirement: Logger with levels
The logger SHALL write to stderr and honor `GROOT_LOG` with the values `error`, `info` (default) and `debug`.

#### Scenario: Default level
- **WHEN** `GROOT_LOG` is unset
- **THEN** `info` and `error` messages are written and `debug` messages are not

#### Scenario: Unknown value
- **WHEN** `GROOT_LOG` has an unknown value
- **THEN** the level falls back to `info`

### Requirement: Runtime adapter
`Bun.*` and `node:*` APIs SHALL be used only inside the runtime adapter. The adapter SHALL pick Bun or Node at startup. It SHALL also report the runtime version, and SHALL measure the RSS of the process tree under each of a list of process ids, with one read of the process table per call. On a system where it cannot read the process table, the RSS SHALL be unknown, not an error.

#### Scenario: Runtime detected
- **WHEN** the server starts under Bun or Node
- **THEN** the adapter reports the matching runtime name and version, and the name is logged at `info` level on stderr

#### Scenario: Tree RSS
- **WHEN** the RSS of a process with one child is measured on macOS or Linux
- **THEN** the result is the sum of the RSS of the process and its child, in bytes

#### Scenario: No process table
- **WHEN** the process table cannot be read (the `ps` command is missing or fails)
- **THEN** the RSS of every asked process is unknown, and no error is thrown

### Requirement: Clean shutdown
The server SHALL exit when stdin closes or on SIGINT/SIGTERM. Before it exits, it SHALL dispose the core, so every language server gets `shutdown` and `exit` and no child process is left. The whole shutdown SHALL be capped at 5 s.

#### Scenario: Client closes stdin
- **WHEN** the client closes the server's stdin
- **THEN** the process exits with code 0

#### Scenario: Servers running at shutdown
- **WHEN** stdin closes while a language server is running
- **THEN** the language server process has exited before groot exits

### Requirement: Workspace root from the front-end
The MCP front-end SHALL resolve the working directory of a call: the first `file://` root from MCP `roots/list` if the client declares the roots capability, otherwise the process working directory. It SHALL refresh the cached roots on `notifications/roots/list_changed`. From that working directory the workspace root SHALL be found as the shell command finds it (the nearest folder with `.git`, else the working directory), and paths in the command and in the answer SHALL be relative to that working directory.

#### Scenario: Client without roots
- **WHEN** the client does not declare the roots capability
- **THEN** tool calls use the process working directory

#### Scenario: Client with roots
- **WHEN** the client declares roots and lists `file:///repo`
- **THEN** tool calls use `/repo` as the working directory

#### Scenario: Client root inside a repo
- **WHEN** the client lists `file:///repo/packages/app` and `/repo` holds `.git`
- **THEN** the workspace root is `/repo`, and `refs greet` prints the paths of other packages as `../lib/…`

### Requirement: Tool schema budget
The `tools/list` result (every tool's name, description, input schema and annotations, as JSON) SHALL be at most 250 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test builds the `tools/list` result, counts its tokens, and fails above 250

#### Scenario: New tool over budget
- **WHEN** a tool is added or a description grows and the total goes above 250 tokens
- **THEN** `bun run verify` fails

### Requirement: Two tools
The server SHALL declare the tools capability and list exactly two tools:
- `groot`: one required string argument `command`, a groot command line (see shell-command). It SHALL run every command of the shell command, the ones that write files (`rename`, `mv`) included.
- `groot_status`: no arguments (see server-status).

There SHALL be no other tool: no tool only for writes, and no alias for a tool of the old API. `groot` SHALL carry the annotations `readOnlyHint: false` and `destructiveHint: true`, because it can rename and move; `groot_status` SHALL carry `readOnlyHint: true`. `groot` SHALL carry `_meta` with `"anthropic/alwaysLoad": true`; `groot_status` SHALL NOT. The description of `groot` SHALL say that it takes one groot command per call, give two or three examples, name `--help` as the list of commands, say that it is not a shell, and say that `rename` and `mv` write files unless `--dry-run` is given. The server SHALL NOT declare the prompts or the resources capability.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists `groot` and `groot_status`, in this order; `groot` has one required string property `command` and no other property, and `groot_status` has no properties

#### Scenario: Annotations
- **WHEN** a client calls `tools/list`
- **THEN** `groot` has `annotations.readOnlyHint === false` and `destructiveHint === true`, and `groot_status` has `readOnlyHint === true`

#### Scenario: No prompt and no resource
- **WHEN** a client sends `initialize`
- **THEN** the result has the `tools` capability and neither `prompts` nor `resources`

#### Scenario: An old tool name
- **WHEN** a client calls `lsp_references`
- **THEN** the result is `isError: true` with the one line `groot: unknown tool "lsp_references"; send a groot command line to the groot tool (--help lists the commands)`, and nothing runs

#### Scenario: An argument beside command
- **WHEN** a client calls `groot` with `{ "command": "rename computeTotal sumItems", "dryRun": true }`
- **THEN** the result is `isError: true` with one line that names `dryRun` and says to put flags such as `--dry-run` into the command line, and nothing runs (an argument is never dropped silently)

### Requirement: Command line splitting
The server SHALL split `command` into words itself and SHALL NOT start a shell. Words are split at white space (a line break counts as white space). Inside single quotes every character is literal. Inside double quotes every character is literal, except that `\"` is a quote and `\\` a backslash. Outside quotes a backslash makes the next character literal. Nothing SHALL be expanded: `$`, `~`, `*` and `?` are plain characters. A first word `groot` SHALL be dropped, so a ready command that groot printed runs as it is. An unquoted word that starts with `|`, `&`, `;`, `<` or `>`, or that holds `$(` or a backquote, SHALL be an error that says the tool is not a shell and names the word; an unclosed quote SHALL be an error. In both cases nothing runs.

#### Scenario: A name with a dollar sign
- **WHEN** `command` is `def $state`
- **THEN** the name is `$state`, with no quotes needed

#### Scenario: A path with a space
- **WHEN** `command` is `outline "src/my file.ts"` or `outline 'src/my file.ts'`
- **THEN** the file is `src/my file.ts`

#### Scenario: A ready command
- **WHEN** an answer listed `groot refs HonoRequest 'src/my dir/request.ts:12'` and the agent sends that line as `command`
- **THEN** it runs as `refs HonoRequest` at `src/my dir/request.ts:12`

#### Scenario: A pipe
- **WHEN** `command` is `refs mergePath | head -20`
- **THEN** the result is `isError: true` with the one line `groot: this tool runs one groot command, not a shell: remove "| head -20" (to see less, use --limit, --offset or --depth)`, and no command runs

#### Scenario: Every printed command splits back
- **WHEN** the tests run
- **THEN** a test quotes words with spaces, quotes and `$` as groot does for a ready command, splits the result, and gets the same words

### Requirement: Result mapping
A call of `groot` SHALL return one text item: what the `groot` bin writes to stdout for the same command line, followed by what it writes to stderr (each error line starts with `groot: `). `isError` SHALL be true when the bin's exit code is 1 and absent otherwise; the list of several matches (exit code 2) and a check that lists errors (exit code 3) are answers, not errors. The server SHALL add no line of its own. The request's cancel signal SHALL stop the command as it stops a core call today.

#### Scenario: An answer
- **WHEN** `command` is `refs sumAll` and one symbol has that name
- **THEN** the text is the stdout of `groot refs sumAll` and `isError` is absent

#### Scenario: Several matches
- **WHEN** `command` is `def HonoRequest` and two symbols have that name
- **THEN** the text is the list with its ready commands and `isError` is absent

#### Scenario: An error
- **WHEN** `command` is `outline nope.ts`
- **THEN** the text is `groot: file not found: nope.ts` and `isError` is true

#### Scenario: Several targets, one failed
- **WHEN** `command` is `def greet noSuchName`
- **THEN** the text is the answer for `greet`, then the line `groot: no symbol named "noSuchName"; try: groot symbols noSuchName`, and `isError` is true

### Requirement: Writes through the one tool
The `groot` tool SHALL run `rename` and `mv` as the shell command does: without `--dry-run` the files are written, with `--dry-run` nothing is written. The MCP server SHALL add no check, no redirect and no text of its own for a write; every refusal is the shell command's (a flag typo, several matches, an incomplete rename).

#### Scenario: A write
- **WHEN** the `groot` tool gets `rename mergePath joinPaths`
- **THEN** the files are edited and the answer is the text of `groot rename mergePath joinPaths`

#### Scenario: A dry run
- **WHEN** the `groot` tool gets `rename mergePath joinPaths --dry-run`
- **THEN** the answer is the dry run text and no file changes

#### Scenario: A flag typo
- **WHEN** the `groot` tool gets `rename mergePath joinPaths --dryrun`
- **THEN** the result is `isError: true` with the unknown flag line, and no file changes

### Requirement: Same answer as the shell command
For every command line, the text of the MCP tool SHALL equal, byte for byte, the stdout and stderr of the `groot` bin run with the same words in the workspace root, when both run with the same load budget. The only differences allowed between the MCP server and the bin are: the load budget (see shell-command "One-shot load budget and notes"), and the clause `repeat the command …` that a process that stays alive adds to a note (see shell-command "One wording"). A new command or flag of the shell command SHALL work over MCP with no change to the MCP front-end.

#### Scenario: Parity test
- **WHEN** the tests run
- **THEN** one table of command lines, with at least one line for every command, for every exit code (0, 1, 2, 3) and for a call with several targets, runs through the shell front-end and through `tools/call` on the same fixture with the same budget, and each pair of outputs is equal

#### Scenario: A command added later
- **WHEN** a command is added to the shell command's table and the MCP front-end is not touched
- **THEN** `tools/call` runs it

### Requirement: Server instructions
The server SHALL send, as `instructions` in the `initialize` result, the MCP form of the instructions block (see agent-guide), followed by `Language servers:` and one line per language present in the workspace with its server and the official link. The whole text SHALL be at most 3,500 characters, so a client that cuts long instructions keeps all of it.

#### Scenario: Instructions on initialize
- **WHEN** a client sends `initialize` on a TypeScript workspace
- **THEN** `instructions` starts with the output of `groot instructions --mcp` and ends with the TypeScript server line

#### Scenario: Length test
- **WHEN** the tests run
- **THEN** a test renders the instructions with every provider present and fails above 3,500 characters
