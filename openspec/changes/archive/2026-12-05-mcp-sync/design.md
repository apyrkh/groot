## Context

See proposal.md for the why. The facts that shape the design:

- The core (`ToolCore.run(name, args, { root })`) already serves both faces. The shell front-end (`src/shell/shell.ts`, `runShell(deps, argv)`) turns a command line into core calls and returns `{ stdout, stderr, code }`. The MCP front-end (`src/mcp/server.ts`) lists the core's operations as typed tools.
- So "one API" needs no new layer: the MCP front-end calls `runShell` in place of `core.run`.
- The core has a `oneShot` mode: a larger load budget (100 projects, 100 dependent files, 200 open documents against 16, 12 and 50) and notes that do not say "repeat the call".
- Backward compatibility has no weight (owner, 2026-12-04). Every choice is judged by: is it the clearest and most reliable thing for an agent, and can we keep it correct.
- Verdicts about groot's value from earlier spikes are provisional (the judgement reset). This design does not use them. It argues from the design: one API, less to maintain, correctness, and tokens that can be counted.

## Goals / Non-Goals

**Goals:**

- One grammar, one output text, one instructions source, for the shell and for MCP.
- A new command works over MCP on the day it is built, with no MCP code.
- No capability is lost, except `occurrence`.
- One MCP tool for every command, writes included (owner decision); `--dry-run` is the preview.

**Non-Goals:**

- No aliases for the old tools and no migration layer.
- No new capability beyond the ports listed in the proposal.
- No daemon, no socket between the shell command and the server.
- No rerun of the agent A/B campaigns, and no rename of the core's internal operation names (see decision 12).
- No work on Python or Java. They run through the same commands and stay frozen.

## Decisions

### 1. Tool shape: one string, `command`

The `groot` tool takes one required string, `command`: a groot command line, with or without the first word `groot`.

Why a string and not an array of words:
- An agent already writes command lines. The instructions block, the help text and every ready command that groot prints (`groot refs HonoRequest src/request.ts:12`) are command lines. With a string they are copied as they are. With an array the agent must split them itself, and the block must explain how.
- Quoting is smaller than in a real shell, because nothing is expanded. `def $state` needs no quotes. Only a word with a space needs them (`outline "src/my file.ts"`), and the splitter reads the same single-quote form that groot prints.

The splitter is about 40 lines: white space, single quotes, double quotes, backslash; no expansion. A first word `groot` is dropped. An unquoted `|`, `&`, `;`, `<`, `>`, `$(` or backquote is an error that names the word and says what to use (`--limit`, `--offset`, `--depth`); nothing runs. So `refs x | head` costs one turn and teaches the right flag. Silent dropping would hide that the answer was not cut.

Alternatives: an array `args` (no quoting at all, but ready commands cannot be pasted, and models tend to put the whole line into one element); both forms (two ways to do one thing).

### 2. Result mapping

The tool text is stdout followed by stderr, the same bytes the bin writes (error lines start with `groot: `). `isError` is true for exit code 1 only. The list of several matches (exit code 2) is a normal answer: it tells the agent what to run next, and the text says so itself (`2 matches for "x"; run one:`). A call with several targets may hold answers and error lines together; `isError` is then true and the answers are still in the text. The server adds no line of its own.

Paths: over MCP there is no working directory of the agent. The working directory of a call is the client's first root, else the process working directory. The workspace root is found from it by the shell's rule (nearest `.git`). All paths, in arguments and in answers, are relative to that working directory.

This needs one shell fix. Today the core prints paths relative to the workspace root, and the shell rewrites the paths of error lines with a regex pass (`pathsFromCwd`, about 55 lines), while answers keep root-relative paths. From a subfolder, an answer then shows `src/a.ts` where the agent must type `../a.ts`. The fix: each call gives the core a display base (the working directory), and the formatters use it. The regex pass is deleted.

Alternative: keep root-relative answers. Rejected: an agent cannot paste a path from an answer into the next command.

### 3. MCP-only capabilities

Compared one by one (input schemas against shell flags, and the goldens):

| MCP today | Shell today | Decision |
|---|---|---|
| `lsp_hover` | none | `groot hover <name> [<place>]`. Its use is a name at a place (a local, a parameter), which `def` does not answer. |
| `symbol_brief` (+ `body`) | none | `groot brief <name> [<place>] [--body]`. |
| `lsp_definition` `kind: type` | none | `groot def … --type`. Same output form as `def`. |
| `lsp_definition` `kind: implementation` | none | `groot impl <name> [<place>]`. Its own command: the answer is a paged list, like `refs`. |
| `lsp_definition` `offset` | none, but the answer prints the hint | `--offset` on `def` (one name) and `impl`. Today the shell prints a hint it cannot take. |
| `lsp_references` `snippets`, `includeDeclaration` | none, but the answer prints `snippets=true` | `--snippets`, `--no-snippets`, `--declaration`. |
| `lsp_diagnostics` | none | `groot check <file>… [--severity …]`. |
| `column` | `at` reads and drops it | `<file>:<line>:<col>` in a place. The note `(2 more on line: cols 30, 51)` then has a way on. |
| `occurrence` | none | Dropped. The column says the same, and the note prints columns. |
| `groot_status` | none | Stays an MCP tool. It describes the process that stays alive; a one-shot process has nothing to show. |

Cost of each port: one row in the command table (the core operation exists), two help lines, and for `hover`, `brief`, `impl`, `def --type` and `check` one block line of about 25 tokens. The help grows from 28 to at most 45 lines (with `grep` and its notes); the block stays within 600 tokens (o200k_base).

Shell-only capabilities (`at`, `grep`, several names in `def`, name lookup with the never-guess list, `instructions`, `--version`) work over MCP with no work. `grep` and `at` came from `main` after the first draft of this proposal; they are rows of the same command table, so they are in the one API with the same text. Their hints move to the one wording too (`grep`: `→ --offset <k>`).

`groot check`, warm and cold. Over MCP the language server stays loaded, so a check is a fresh type check of the files on a loaded project. In a shell each call starts the server and loads what the files import. Measured on this repo (about 130 source files, tsgo, a new process per call): 0.07 to 0.14 s for 1 to 5 files. Not measured: a large repo, and a workspace below TypeScript 7, where diagnostics come from a second server (about 1.2 s to start, from the README). One command serves both honestly because its text makes the same promise in both: the errors of these files as saved on disk now. It never promises a speed. The one-shot process waits longer for a check (30 s against 5 s), because it cannot answer later; when the wait ends first, the file says "did not finish", never `clean`. Task 6.3 measures the cold cost on a large repo before the help text is final.

`groot check` exits 0 when the check ran, also when the files have errors. Exit codes speak of groot's call: 1 becomes `isError`, and a type error is an answer. Alternative: a non-zero code like `tsc`. Rejected: it would need a fourth code, or would turn every finding into `isError` over MCP.

### 4. One-shot against a process that stays alive

The mode stays in the core, named by the lifetime of the process, not by the transport. Three things depend on it, and nothing else:

1. The load budget. The shell loads 100 / 100 / 200 per call. The MCP server keeps 16 / 12 / 50, because what it loads stays in memory for the session (a cold name search on a large TypeScript monorepo with the shell budget takes about 0.6-1.1 s and 0.7-1.1 GB).
2. One clause. Where a repeat of the same command really continues the work in the server, the note adds `repeat the command to load …`. The rest of the note is the same text.
3. Waits that a one-shot process cannot make up for later (the check wait).

"Repeat the command" stays true over MCP: the server keeps the opened projects, so the same command loads the next 16.

One wording replaces the two vocabularies of today:

| Today | After |
|---|---|
| `+3 more → offset=20 · snippets=true for source lines` | `+3 more → --offset 20 · --snippets for source lines` |
| `+2 nested → depth=2`, `+3 more → limit=5 or a longer query` | `+2 nested → --depth 2`, `+3 more → --limit 5 or a longer query` |
| `dryRun=true` or `--dry-run`, by mode | `--dry-run` |
| `(server warming up, 8.2s — retry)` | `(the language server was still loading after 8.2 s; the answer may be incomplete)`; the server adds `; repeat the command` |
| `+8 more hits in 5 files → offset=2, or narrow with a path` (`grep`) | `+8 more hits in 5 files → --offset 2, or narrow with a path` |
| `(searched 16 of 20 projects; repeat the call to load more)` and the one-shot variant | `(searched 16 of 20 projects; use a longer query, or rg for the rest)`; the server adds `repeat the command to load more, or ` |
| `use lsp_hover`, `suggests lsp_workspace_symbol`, `run lsp_diagnostics` | `use groot hover`, `try: groot symbols <name>`, `run groot check` |
| `or rename through the groot MCP server (lsp_rename …)` | removed: no text points to the other transport |
| `… (retry)` after a file changed during a write | `… (run the command again)` |
| `+440 more lines → Read lines 61-500 or outline` | `+440 more lines → read lines 61-500 or groot outline` (no tool of one client is named) |

A test scans the goldens and the note sources for the old words. Another renders every note in the one-shot form and fails on `repeat`.

Alternative: one budget for both (the shell's). Then the clause would be rare. Not taken here: it changes how much memory the server holds, and that needs its own measurement. It can follow as a small change.

### 5. Instructions

One source: the list of block lines. Two forms differ only in the header and the intro line. The lines are equal because the MCP tool takes the first word `groot`, so `` `groot def <name>` `` is valid in both.

- Shell form: `groot instructions`, `skills/groot/shell-instructions.md`, the README.
- MCP form: `groot instructions --mcp`, `skills/groot/mcp-instructions.md`, the server's `instructions` (plus the language server lines), this repo's `CLAUDE.md`.

A draft of the MCP form is 563 tokens and 1,944 characters. The spec caps the server's `instructions` at 3,500 characters, under the 4,096 at which Claude Code is reported to cut them, with room for the language server lines.

The MCP form says in its intro that `rename` and `mv` write files and that `--dry-run` previews.

Removed: the guide (`GUIDE_LINES`), the `groot_guide` prompt, the `groot://guide` resource, `skills/groot/SKILL.md` with `scripts/gen-skill.ts`, and `skills/groot/agent-instructions.md`. They are four more copies of text that named the typed tools. A client that ignores `instructions` still has the tool description (it names `--help`) and `groot --help` through the tool.

The intro of the MCP form does not say "smaller than `rg` or `cat`" as a measured claim about agents; it says when to use the tool, as the shell form does today.

### 6. Writes over MCP: one tool

Owner decision (2026-12-04): one tool. `groot` runs every command, `rename` and `mv` included, exactly as the shell command does. There is no `groot_write` tool, no redirect line, and no difference in meaning between the transports for any command line.

What follows from it:
- The tool is honest about writes: `readOnlyHint: false`, `destructiveHint: true` (a rename or a move changes files), `idempotentHint: false`. Its description says that `rename` and `mv` write files and that `--dry-run` previews. `groot_status` keeps `readOnlyHint: true`.
- A client's permission system sees one tool name. "Allow groot" means "allow every rename and move". A client that auto-approves only read-only tools asks for every call. This cost is known and accepted: it is the same trust a user gives the `groot` shell command when they allow it in a shell.
- The safety that stays is in groot itself, the same in both transports: a typo in a flag is an error and never a write, several matches give a list and never a write, a rename that would be incomplete refuses and writes nothing, and `--dry-run` shows the edits.

Alternatives that were on the table and are not taken: a second tool `groot_write` for `rename` and `mv` (one more tool, a redirect error, and one place where the transports differ); a `write: true` argument (permission systems do not look at arguments); dry run by default over MCP (the same line would mean two things).

Codex CLI (S15, a fact about the client, not a verdict): `codex exec` needs `mcp_servers.groot.default_tools_approval_mode="approve"`, or every call fails. The README says so, and that this approves writes too.

### 7. Tests and goldens

- Go: `test/mcp/guide.test.ts`, `test/mcp/always-load.test.ts`, `test/mcp/schema-budget.test.ts` (their checks move into the new server test and the block test), and the JSON schema part of `test/core/args.test.ts`.
- Rewritten: `test/mcp/server.test.ts` (two tools, annotations, splitting, mapping, a real rename through the tool, instructions), `test/e2e.test.ts` (real bins, command lines).
- Stay: the goldens of the core operations (`test/tools/golden`, 249 files) and of the shell (`test/shell/golden`). They now cover both transports. The ones that hold a hint, a note or a tool name move once.
- New:
  - The parity test. One table of command lines (every command; exit codes 0, 1 and 2; several targets) runs through `runShell` and through `tools/call` with an in-memory MCP client, on one fixture with one budget. Each pair must be equal.
  - A bin parity test in e2e: a few lines through `dist/groot.js` and through `dist/cli.js`.
  - Splitter tests, with the round trip of every word that the ready-command quoting can print.
  - Table checks: help names every command and flag of the table and nothing else; every block line is a command that the table knows.
  - The word scan and the one-shot scan of decision 4.

### 8. Benchmarks and README

- `bench/client.ts` and the groot flows of `bench/tokens.ts` and `bench/latency.ts` call typed tools by position. They are rewritten to send command lines by name. A name with several matches then costs a list and a second call, and the flow counts both. So no old per-task number carries over.
- Measured again: the size of `tools/list` and of `instructions`, the per-task tokens with the totals, warm latency through the tool, the cold cost of `groot check`.
- Kept as history: the last results of the typed tools (renamed, marked "measured on the 10 typed tools") and every A/B section of `docs/BENCHMARKS.md`, with the same mark.
- Not rerun: the A/B campaigns. The harness is updated to name the new tools and block so it runs.
- The README on the day this ships: the commands once, with the two ways to send them; install lines; the shell form of the block; the note on writes and Codex; configuration and limits. Numbers only from the new measurements: the schema and instructions size, the output benchmark total if the rerun gives one, warm latency. It drops the "5.3x", the "1280-token schema of the 10 tools", the 9-row task table and the three A/B results in "Why groot", because all were measured on the typed tools. The S16 size line (`groot refs` and `groot def` against `rg -n` and `cat`) is tool output of commands whose text does not change for those answers; task 7.3 measures it again before it stays.

### 9. Versioning and names

Decided: this change ships as 0.7.0, with no version bump. The 0.7.0 on `main` is not published and has no tag, and npm has 0.6.0. If the two-API build is never published, no user ever gets the shell grammar that this change breaks, and there is one upgrade step. The "Release notes 0.7.0" in `docs/project-context.md` are rewritten.

Upgrade notes from 0.6.0, in full:
- The MCP tools are now `groot` and `groot_status`. `groot` takes one command line and runs every command, `rename` and `mv` included. The 9 `lsp_*`, `outline` and `symbol_brief` tools are gone, with no alias. Allow-lists and instructions that name them must be replaced.
- Symbols are addressed by name; a file and a line are needed only when groot lists several matches.
- The `groot_guide` prompt, the `groot://guide` resource, `SKILL.md` and `agent-instructions.md` are gone. Use `groot instructions` or `groot instructions --mcp`.
- The package has a second bin, `groot`.

The package keeps the name `groot-mcp` and both bins. `npx -y groot-mcp` must start the server, and `npx` runs the bin with the package's name. The npm name `groot` is taken.

Not taken: publish 0.7.0 as it is and ship this as 0.8.0. It would publish an API for one version only.

### 10. Locked decisions that change

The owner's go on this proposal is the go for each of these. Text in `docs/project-context.md`:

- **§0 "Agent-friendly addressing"** and **§1 "Symbol addressing"**: from `file + line + symbol`, optional `column` / `occurrence`, to: by name; a place (`<file>[:<line>[:<col>]]`) when groot lists several matches; `at <file>:<line>` for a line.
- **§1 "`lsp_rename`"**: becomes "`rename` applies edits to disk and returns a compact summary; `--dry-run` previews. The same over MCP, through the one `groot` tool".
- **§1 "Scope from D9"**: "New features go to the `groot` shell command; the MCP server stays as it is" becomes "the command line is the one API; the MCP server takes the same command lines".
- **§1 "Output"**: "Paths relative to the workspace root" becomes "paths relative to the working directory (over MCP: the client's root)".
- **§1 "Positioning"**: "All tools stay" becomes "all capabilities stay, as commands". The claim rule stays and gets one more line: a number measured on the typed tools is history, not a claim.
- **§0 "Small, stable tool surface"**: two tools; the surface that grows is the command list.
- **A2 "Tool contract"** (common input, extra inputs, output formats) and **C4, C5**: marked as replaced by the `shell-command` spec; the output shapes stay, the hints change (decision 4).
- **A3**: "Tool names: `lsp_*` …" becomes a note that these are internal operation names. "Neutral argument spec: the MCP JSON schema is derived from it" is removed.
- **C4 "All tool schemas together stay at or under 1,800 tokens"**: becomes 250 tokens for `tools/list`.
- **D9 rules**: "The MCP server stays as it is; no new MCP tools" is replaced. Two points under "Decided after the rescan, not planned now" are decided now, before the rescan: `groot check` is built, and "the future of the 10 MCP tools" is answered. The third (a warm server behind the command) stays open.
- **`CLAUDE.md`**: the "Code navigation (groot MCP)" block is replaced by the MCP form of the block. The rule "Tool output: plain text from pure formatters, locked by golden tests" stays as it is.

### 11. Size of the work

43 tasks in 9 groups (tasks.md). The order: the shell grammar and wording first (it moves the goldens once), then the MCP front-end (small), then instructions, tests, bench, docs.

What goes:
- Files deleted (6, 166 lines): `skills/groot/SKILL.md` (16), `skills/groot/agent-instructions.md` (9), `scripts/gen-skill.ts` (12), `test/mcp/guide.test.ts` (103), `test/mcp/always-load.test.ts` (14), `test/mcp/schema-budget.test.ts` (12).
- Code removed in place (about 300 lines): the guide, the skill and the agent block in `src/guide.ts` (about 70 of 121); the prompt, resource and tool-list code in `src/mcp/server.ts` (about 45 of 94); `toJsonSchema` and the argument descriptions (about 65); the path rewrite pass and the disk check of the `def` rule in `src/shell/shell.ts` (about 65); the two-vocabulary branches in `src/core/notes.ts` and the formatters (about 35); `occurrence` (about 20).
- README: "Teach your agent", the "Tools" table and the task table (about 60 lines).
- Rewritten, not deleted: `test/mcp/server.test.ts` (189), `test/e2e.test.ts` (314), `bench/client.ts` (113), the flows in `bench/tokens.ts` (1,353) and `bench/latency.ts` (149).

Honest size: this deletes about 6 files and 450 to 500 lines and rewrites about 2,100, most of them benchmark flows. The core operations and their formatters stay. The gain is not fewer lines; it is that each capability has one grammar, one text and one set of goldens.

### 12. Internal operation names

The core keeps its operation names (`lsp_references`, `symbol_brief`, …) in code and in the capability specs. After this change no agent sees them: a test fails when one shows in printed text. Renaming them to the command names is a mechanical change over the code and about 60 spec lines; it is left out to keep this change reviewable.

## Decisions without the user

Choices made inside the direction the owner gave. None changes a locked decision beyond the list in decision 10.

- The argument is called `command`.
- Flag and command names: `--type`, `impl`, `hover`, `brief`, `check`, `--declaration`, `--snippets` / `--no-snippets`, `--severity`, `--mcp`.
- `groot check` exits 0 when the files have errors.
- The `groot` tool carries `readOnlyHint: false` and `destructiveHint: true`, because it can rename and move; `groot_status` is read-only.
- `groot` is marked always-load; `groot_status` is not.
- Budgets: `tools/list` 250 tokens, a block form 600 tokens, server `instructions` 3,500 characters, help 45 lines.
- `grep` and `at` (from `main`) keep their behaviour; only their hints and paths move to the one wording. `grep` gets a block line and help lines like every command.
- `groot_status` stays an MCP tool only; there is no `groot status` command, because a one-shot process has nothing to show.
- The one-shot check wait is 30 s.
- The server keeps its load budget (16 / 12 / 50).
- The A/B campaigns are not rerun in this change.
- Internal operation names stay (decision 12).

Made during the build:

- The core gets the working directory of a call (`RunOptions.cwd`) and gives the formatters a path base; a path inside the workspace root is printed from the working directory, any other path stays absolute. The front ends pass real paths.
- A column in a place is checked by the shell before the call: when it is not inside the name, the error names the columns where the name is on that line.
- The "for the file, write `./<name>`" hint is added only in `def`, the one command where an argument can be a name or a place.
- An error of an operation is printed with every line it has (one or two), each with `groot: `. The position error is now two lines: the error with `try: groot symbols <name>`, then `line N: <text>`.
- Texts that named a JSON argument are reworded: `newPath exists` is `the target exists`, `bad argument "newName"` is `bad new name`. The core's own `unknown tool` line says `unknown operation`, because the names are internal now.
- A tool name that is not `groot` or `groot_status` gets one line, `groot: unknown tool "<name>"; send a groot command line to the groot tool (--help lists the commands)`, with `isError`. A call without `command` gets a one-line error too, and so does a call with any argument beside `command` (found in review: an old `dryRun: true` was dropped and the rename wrote).
- The splitter also refuses a redirect with a file descriptor (`2>&1`), and says for `$(…)` and a backquote that the value must be written itself.
- `groot check`: a file whose check gave no answer within the wait has the header `<file> — not finished` and the note; before, the header said `clean` above the note.
- Refusals of a rename or a move while the server loads or imports use one text for both (`<op> not started, nothing written: …`), from `src/core/notes.ts`.
- Two error texts of the frozen languages named old tools (`lsp_move_file`, `lsp_diagnostics`, `dryRun`); they now name `groot mv`, `groot check` and `--dry-run`. Nothing else in Python or Java changed.
- `ToolSpec.description` is removed with the argument descriptions: no client lists the operations.
- The help is 38 lines (budget 45). Its `instructions` example is `groot instructions --mcp`, because a redirect (`>> AGENTS.md`) is not a command line the MCP tool takes.
- The two instruction files are written with the bin itself (`node dist/groot.js instructions > …`); there is no generator script.
- `tools/list` is 192 tokens (budget 250).

## Risks / Trade-offs

- [A client checks no arguments] → groot answers a bad command with a one-line error that names the fix, as the shell does. Cost: one turn.
- [An agent sends a pipe or two commands] → the splitter error names the word and the flag to use. Tested.
- [Permissions are coarser than 10 tools] → accepted by the owner. One tool reads and writes; the description and the annotations say so, and `--dry-run` previews. groot's own refusals (typo in a flag, several matches, an incomplete rename) are the same in both transports.
- [A client hides tools behind a search] → the `groot` tool is marked always-load, and the server `instructions` name them.
- [A client cuts long instructions] → the 3,500-character cap, tested with every provider present.
- [The parity test passes while the bins differ] → the e2e bin parity test runs the real `dist` files.
- [Benchmark flows by name cost more requests than flows by position] → that is the real cost of the API and must be in the numbers. The README gets only what the rerun shows.
- [Java: "repeat this call in 30 s" while importing is not true in a one-shot shell] → Java is frozen and this text is not changed here; the word scan lists it as the one known exception, and the note names `groot_status`, which only the server has.
- [Dogfood breaks during the build] → this repo's `.mcp.json` runs `dist/cli.js`; after the build the session must reconnect, and `CLAUDE.md` gets the new block in the same change.

## Migration Plan

One pull request, no flags and no steps. Before the merge: `bun run verify`, the manual frozen tests (`bun run test:frozen`) once, because Python and Java share the commands, and the benchmark rerun. After the merge the owner publishes 0.7.0 and tags it. Rollback is a revert of the pull request; nothing is published before the owner's publish.

## Open Questions

None. The owner answered the five questions of the first draft on 2026-12-04 (proposal.md, "Owner decisions"); this design and tasks.md are written for those answers.
