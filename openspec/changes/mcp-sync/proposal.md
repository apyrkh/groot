## Why

groot has two faces with two APIs. The MCP server has 10 typed tools, addressed by `file + line + symbol`. The `groot` shell command is addressed by name and has commands the server has not (`at`, several names in `def`), while the server has tools the command has not (`lsp_hover`, `symbol_brief`, `lsp_diagnostics`, `kind`). Every feature must be built, documented and tested twice, and the two already disagree: the shell prints hints such as `offset=30` and `snippets=true` and names `lsp_*` tools, which are words of the other API.

The owner's decision (2026-12-04): one API. The project is in early alpha and backward compatibility has no weight. This change makes the command line the one API and the MCP server a second way to send it.

## What Changes

- **BREAKING** The MCP server exposes 3 tools in place of 10: `groot` (one argument, `command`, a groot command line), `groot_write` (the same argument, only for `rename` and `mv`) and `groot_status`. The 9 typed tools go away with their schemas.
- The MCP answer is the text the shell command prints for the same command line. Exit code 1 becomes `isError`. A list of several matches (exit code 2) is a normal answer.
- **BREAKING** The MCP guide, the `groot_guide` prompt, the `groot://guide` resource, `skills/groot/SKILL.md` and `skills/groot/agent-instructions.md` go away. One instructions block has two forms from one source: for a shell (`groot instructions`) and for the MCP tool (`groot instructions --mcp`, also the server's `instructions`).
- Every capability that only the MCP side had becomes a command: `groot hover`, `groot brief`, `groot impl`, `groot def --type`, `groot check`, and the flags `--snippets`, `--no-snippets`, `--declaration` and `--offset` on `def`. A place may carry a column: `<file>:<line>:<col>`. `occurrence` is dropped (the column says the same).
- **BREAKING** Shell shape fixes, for both transports at once:
  - One wording. Hints are flags as typed (`--offset 30`, `--depth 2`, `--snippets`, `--dry-run`). Notes and errors name commands (`groot symbols`, `groot check`), never an MCP tool or a JSON argument. A process that stays alive may add one clause, `repeat the command to load …`, where a repeat really continues; nothing else differs.
  - Every path in an answer is relative to the working directory, like the paths in the arguments. Today answers are relative to the workspace root and errors are rewritten by a text pass.
  - In `groot def` with several names, an argument is a place only by its text (it has a `/` or ends in `:<line>`), never because a file of that name happens to exist.
  - An error keeps its second line (today the shell cuts it).
- Benchmarks, the README and `docs/project-context.md` are updated. The README keeps only numbers measured on the new shape.
- Version: this ships as 0.7.0, which is not published yet. See the open questions.

Not in this change: new capabilities beyond the ports above, a daemon behind the shell command, a rerun of the agent A/B test, any work on Python or Java (they keep working through the same commands, frozen).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: 3 tools in place of 10; the command line argument and how it is split; result mapping; the write tool; server instructions; no prompt and no resource; the schema budget.
- `shell-command`: new commands and flags; the place with a column; paths from the working directory; the `def` argument rule; one wording; the instructions command; one-shot notes.
- `agent-guide`: replaced. One instructions source with a shell form and an MCP form.
- `tool-core`: no JSON schema from the argument table; the warming note.
- `read-tools`, `rename`, `file-move`, `outline`, `workspace-symbol`: hints, notes and errors in the one wording.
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

- **Permissions get coarser.** A client approves or denies per tool. With one tool, a read and a write look the same. This is why the proposal has `groot_write`; it costs a third tool and one redirect error. See question 1.
- **Arguments are not checked by the client.** A typed schema lets a client reject a bad call before it is sent. Now groot rejects it, with a one-line error. The cost is one extra turn on a bad call.
- **The instructions get longer.** A draft of the new tool list counts 277 tokens (today 1,278) and a draft of the MCP block 563 tokens (today's guide: 253). The session cost falls by about 690 tokens, but more of it is text the client may cut (the block is kept under 3,500 characters for that reason).
- **A client that hides tools behind a search** now finds groot by one tool description, not by ten names. The two command tools are marked always-load to limit this.

None of these makes the design unworkable.

## Open questions for the owner

1. **Writes over MCP.** `rename` and `mv` write files, and a client's permission system sees only the tool name. Options: (a) one tool that also writes, marked as destructive, so "allow groot" means "allow writes"; (b) two tools: `groot` never writes (it takes `rename` and `mv` only with `--dry-run`) and `groot_write` takes `rename` and `mv`; (c) dry run by default over MCP, which makes the two transports differ. **Recommended: (b).** The grammar stays one; only the tool that receives a write differs. Cost: about 40 schema tokens, one sentence in the MCP block, and a one-line error when a write is sent to `groot`.
2. **MCP-only capabilities: keep all as commands?** `hover`, `brief`, `impl`, `def --type`, `check`, `--snippets`, `--declaration`, the column. Each costs a row in the command table, two help lines and, for five of them, one block line (about 25 tokens each). `groot check` in a shell is a cold type check: 0.07-0.14 s for 1 to 5 files on this repo with tsgo; a large repo and a workspace below TypeScript 7 (a second server) are not measured yet. **Recommended: keep all.** Whether agents use them is not known, and none costs real complexity. `occurrence` is the one input dropped.
3. **Shell shape changes** (hints as flags, paths from the working directory, the `def` argument rule by text only, two-line errors, the reworded notes). **Recommended: all of them**, in this change, because it defines the one API and every golden moves once.
4. **Version.** 0.7.0 is built and not published; npm has 0.6.0. **Recommended: this change ships as 0.7.0**, and the two-API build is never published. Then no published version has the shell grammar that this change breaks, and there is one set of upgrade notes (0.6.0 to 0.7.0). The other option is to publish 0.7.0 now and ship this as 0.8.0.
5. **`SKILL.md`, the prompt and the resource go away.** They are three more copies of the instructions. **Recommended: remove them**; the server's `instructions`, the tool description and `groot --help` (which works over MCP too) remain.
