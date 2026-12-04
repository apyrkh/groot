## Why

groot has two faces with two APIs. The MCP server has 10 typed tools, addressed by `file + line + symbol`. The `groot` shell command is addressed by name and has commands the server has not (`at`, `grep`, several names in `def`), while the server has tools the command has not (`lsp_hover`, `symbol_brief`, `lsp_diagnostics`, `kind`). Every feature must be built, documented and tested twice, and the two already disagree: the shell prints hints such as `offset=30` and `snippets=true` and names `lsp_*` tools, which are words of the other API.

The owner's decision (2026-12-04): one API. The project is in early alpha and backward compatibility has no weight. This change makes the command line the one API and the MCP server a second way to send it.

## What Changes

- **BREAKING** The MCP server exposes 2 tools in place of 10: `groot` (one argument, `command`, a groot command line; it runs every command, `rename` and `mv` included) and `groot_status`. The 9 typed tools go away with their schemas. There is no `groot_write` tool and no alias for an old tool.
- The MCP answer is the text the shell command prints for the same command line. Exit code 1 becomes `isError`. A list of several matches (exit code 2) is a normal answer.
- **BREAKING** The MCP guide, the `groot_guide` prompt, the `groot://guide` resource, `skills/groot/SKILL.md` and `skills/groot/agent-instructions.md` go away. One instructions block has two forms from one source: for a shell (`groot instructions`) and for the MCP tool (`groot instructions --mcp`, also the server's `instructions`).
- Every capability that only the MCP side had becomes a command: `groot hover`, `groot brief`, `groot impl`, `groot def --type`, `groot check`, and the flags `--snippets`, `--no-snippets`, `--declaration` and `--offset` on `def`. A place may carry a column: `<file>:<line>:<col>`. `occurrence` is dropped (the column says the same).
- The commands that `main` added to the shell (`groot grep`, `groot at`, several names in `groot def`) are part of the one API and run over MCP like every other command.
- **BREAKING** Shell shape fixes, for both transports at once:
  - One wording. Hints are flags as typed (`--offset 30`, `--depth 2`, `--snippets`, `--dry-run`). Notes and errors name commands (`groot symbols`, `groot check`), never an MCP tool or a JSON argument. A process that stays alive may add one clause, `repeat the command to load …`, where a repeat really continues; nothing else differs.
  - Every path in an answer is relative to the working directory, like the paths in the arguments. Today answers are relative to the workspace root and errors are rewritten by a text pass.
  - In `groot def` with several names, an argument is a place only by its text (it has a `/` or ends in `:<line>`), never because a file of that name happens to exist.
  - An error keeps its second line (today the shell cuts it).
- Benchmarks, the README and `docs/project-context.md` are updated. The README keeps only numbers measured on the new shape.
- Version: this ships as 0.7.0, which is not published yet. No version bump.

Not in this change: new capabilities beyond the ports above, a daemon behind the shell command, a rerun of the agent A/B test, any work on Python or Java (they keep working through the same commands, frozen).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: 2 tools in place of 10; the command line argument and how it is split; result mapping; server instructions; no prompt and no resource; the schema budget.
- `shell-command`: new commands and flags; the place with a column; paths from the working directory; the `def` argument rule; one wording; the instructions command; one-shot notes.
- `agent-guide`: replaced. One instructions source with a shell form and an MCP form.
- `tool-core`: no JSON schema from the argument table; the warming note.
- `read-tools`, `rename`, `file-move`, `outline`, `workspace-symbol`, `diagnostics`: hints, notes and errors in the one wording; a file whose check did not finish is never called clean.
- `position-resolution`: no `occurrence`.
- `symbol-brief`: reached as `groot brief`, not as a listed tool.
- `benchmark`: the groot flows send command lines; numbers of the typed tools are history.
- `release`: package contents, README content and the schema budget in the token benchmark.
- `project-tooling`: the block in `CLAUDE.md`.

## Impact

- Code: `src/mcp/server.ts` (rewritten, smaller), `src/shell/` (new commands, a command line splitter, the path pass removed), `src/guide.ts` (smaller), `src/core/args.ts` and the tool argument tables (descriptions and the schema go), `src/core/notes.ts` and the formatters (one wording), `src/groot.ts`, `src/cli.ts`.
- Tests: `test/mcp/*` rewritten; a new test that both transports print the same bytes; goldens that hold a hint or a tool name change.
- Bench and docs: `bench/client.ts`, `bench/tokens.ts`, `bench/latency.ts`, `bench/ab/*` (tool names only), `docs/BENCHMARKS.md`, `README.md`, `CLAUDE.md`, `docs/project-context.md`, `skills/groot/`.
- Users on 0.6.0: every MCP tool name changes. Agent instructions and allow-lists that name `lsp_*` tools stop working and must be replaced. There is no alias and no migration layer.
- Locked decisions that change (design.md, "Locked decisions that change"): symbol addressing, the `lsp_rename` row, the D9 scope row, the output path rule, the tool contract sections A2, C4 and C5, the 1,800-token schema budget, and two D9 "decided after the rescan" points. The owner's go on this proposal is the go for them.

## What speaks against the design

- **Permissions get coarser.** A client approves or denies per tool. With one tool, a read and a write look the same: "allow groot" means "allow every rename and move". The owner accepts this (decision 1 below); `--dry-run` stays the way to preview.
- **Arguments are not checked by the client.** A typed schema lets a client reject a bad call before it is sent. Now groot rejects it, with a one-line error. The cost is one extra turn on a bad call.
- **The instructions get longer.** The tool list gets much smaller (today 1,278 tokens) and the MCP block longer than today's guide (253 tokens). More of the session cost is text the client may cut (the block is kept under 3,500 characters for that reason).
- **A client that hides tools behind a search** now finds groot by one tool description, not by ten names. The `groot` tool is marked always-load to limit this.

None of these makes the design unworkable.

## Owner decisions (2026-12-04)

The proposal asked five questions. The owner answered them with the "go":

1. **Writes over MCP: one tool.** `groot` runs every command, writes included. No `groot_write`, no redirect, no dry run by default. The tool is not marked read-only.
2. **MCP-only capabilities: all stay**, as commands in the one API: `hover`, `brief`, `impl`, `def --type`, `check`, `--snippets`, `--declaration`, the column. `occurrence` is the one input dropped. `grep` and `at` from `main` are in the one API too.
3. **Shell shape changes: all of them**, in this change (hints as flags, paths from the working directory, the `def` argument rule by text only, two-line errors, the reworded notes).
4. **Version: 0.7.0**, no bump. The two-API build is never published.
5. **`SKILL.md`, the prompt and the resource go away.** The server's `instructions`, the tool description and `groot --help` (which works over MCP too) remain.

Also decided: no backward-compatible alias for any old `lsp_*` tool, and the load budgets keep their difference (one-shot shell 100 / 100 / 200, MCP server 16 / 12 / 50).
