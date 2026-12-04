## ADDED Requirements

### Requirement: Three tools
The server SHALL declare the tools capability and list exactly three tools:
- `groot`: one required string argument `command`, a groot command line (see shell-command). It SHALL never write a file.
- `groot_write`: the same argument. It SHALL take only the commands that write files, `rename` and `mv`, with or without `--dry-run`.
- `groot_status`: no arguments (see server-status).

`groot` and `groot_status` SHALL carry the annotation `readOnlyHint: true`. `groot_write` SHALL carry `readOnlyHint: false` and `destructiveHint: true`. `groot` and `groot_write` SHALL carry `_meta` with `"anthropic/alwaysLoad": true`; `groot_status` SHALL NOT. The description of `groot` SHALL say that it takes one groot command per call, give two or three examples, name `--help` as the list of commands, and say that it is not a shell. The server SHALL NOT declare the prompts or the resources capability.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists `groot`, `groot_write` and `groot_status`, in this order; the first two have one required string property `command` and no other property, and `groot_status` has no properties

#### Scenario: Annotations
- **WHEN** a client calls `tools/list`
- **THEN** `groot` and `groot_status` have `annotations.readOnlyHint === true`, and `groot_write` has `readOnlyHint === false` and `destructiveHint === true`

#### Scenario: No prompt and no resource
- **WHEN** a client sends `initialize`
- **THEN** the result has the `tools` capability and neither `prompts` nor `resources`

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
A call of `groot` or `groot_write` SHALL return one text item: what the `groot` bin writes to stdout for the same command line, followed by what it writes to stderr (each error line starts with `groot: `). `isError` SHALL be true when the bin's exit code is 1 and absent otherwise; the list of several matches (exit code 2) is an answer, not an error. The server SHALL add no line of its own. The request's cancel signal SHALL stop the command as it stops a core call today.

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

### Requirement: Write commands go to the write tool
The `groot` tool SHALL refuse `rename` and `mv` without `--dry-run`, with `isError: true` and one line that names `groot_write` and `--dry-run`; nothing SHALL be written. With `--dry-run` it SHALL run them. The `groot_write` tool SHALL refuse every command other than `rename` and `mv` with one line that names the `groot` tool. These two lines are the only text the MCP server has that the shell command has not.

#### Scenario: A write sent to the read tool
- **WHEN** the `groot` tool gets `rename mergePath joinPaths`
- **THEN** no file changes, and the result is `isError: true` with `groot: rename writes files: send this command to the groot_write tool, or add --dry-run to preview`

#### Scenario: A dry run in the read tool
- **WHEN** the `groot` tool gets `rename mergePath joinPaths --dry-run`
- **THEN** the answer is the dry run text and no file changes

#### Scenario: A write
- **WHEN** the `groot_write` tool gets `rename mergePath joinPaths`
- **THEN** the files are edited and the answer is the text of `groot rename mergePath joinPaths`

#### Scenario: A read sent to the write tool
- **WHEN** the `groot_write` tool gets `refs mergePath`
- **THEN** the result is `isError: true` with `groot: groot_write takes only rename and mv: send this command to the groot tool`

### Requirement: Same answer as the shell command
For every command line, the text of the MCP tool SHALL equal, byte for byte, the stdout and stderr of the `groot` bin run with the same words in the workspace root, when both run with the same load budget. The only differences allowed between the MCP server and the bin are: the load budget (see shell-command "One-shot load budget and notes"), the clause `repeat the command …` that a process that stays alive adds to a note (see shell-command "One wording"), and the two lines of "Write commands go to the write tool". A new command or flag of the shell command SHALL work over MCP with no change to the MCP front-end.

#### Scenario: Parity test
- **WHEN** the tests run
- **THEN** one table of command lines, with at least one line for every command, for every exit code (0, 1, 2) and for a call with several targets, runs through the shell front-end and through `tools/call` on the same fixture with the same budget, and each pair of outputs is equal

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

## MODIFIED Requirements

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
The `tools/list` result (every tool's name, description, input schema and annotations, as JSON) SHALL be at most 320 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test builds the `tools/list` result, counts its tokens, and fails above 320

#### Scenario: New tool over budget
- **WHEN** a tool is added or a description grows and the total goes above 320 tokens
- **THEN** `bun run verify` fails

## REMOVED Requirements

### Requirement: Tool list comes from the core
**Reason**: The server no longer lists the core's operations. It lists three fixed tools (see "Three tools"), and an agent reaches every operation through a command line.
**Migration**: Replace a call of a typed tool with the `groot` tool and the command: `lsp_references` → `refs`, `lsp_definition` → `def` (`--type`, or `impl` for implementations), `lsp_hover` → `hover`, `symbol_brief` → `brief`, `lsp_diagnostics` → `check`, `outline` → `outline`, `lsp_workspace_symbol` → `symbols`; `lsp_rename` → `rename` and `lsp_move_file` → `mv` in the `groot_write` tool. There is no alias.

### Requirement: Tool calls go through the core
**Reason**: `tools/call` now runs the shell front-end, which calls the core (see "Result mapping"). An unknown tool name is a protocol error of the three-tool list, not a core answer.
**Migration**: None.

### Requirement: Routing guide on every channel
**Reason**: The guide described the typed tools. The instructions block is now the one text (see "Server instructions"), and `--help` is a command that works over MCP, so the `groot_guide` prompt and the `groot://guide` resource are copies with no use.
**Migration**: A client that read the prompt or the resource reads `instructions`, or calls the `groot` tool with `--help` or `instructions --mcp`.
