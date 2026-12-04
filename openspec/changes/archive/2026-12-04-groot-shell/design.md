## Context

The spike (S16, PR #74) is on `main`: `src/groot.ts` (bin entry), `src/shell/shell.ts` (argument parsing, name resolution, dispatch), `src/boot.ts` (start-up shared with `src/cli.ts`), `test/shell.test.ts`. It calls `ToolCore.run` and prints the tool text. For names it parses the text of `lsp_workspace_symbol` back into entries. Each call starts the server, answers, and stops it (0.1 to 0.8 s cold on TypeScript, S16). See proposal.md for the why and the scope.

## Goals / Non-Goals

**Goals:** the spec in `specs/shell-command/spec.md`, on the spike's structure, with the least new code.

**Non-Goals:** a daemon or socket (decided: only after the dogfood rescan); new reading helpers; a shell form of `lsp_diagnostics`, `lsp_hover` or `symbol_brief` (`groot check` is D9 item 4); Python and Java tests or tuning; any change to MCP tool output.

## Decisions without the user

- **Structured symbol search, not parsed text.** Split `lsp_workspace_symbol` into a core function that returns entries (name, container, label, path, line, the declaration line text and the tier) and the formatter. The MCP tool calls both, so its output stays byte-equal (existing goldens prove it). Built: the shell gets the entries as `ToolResult.data`, an optional field that the MCP server never sends; `lsp_definition` sets it too (its places), for the file-without-line step. Reason: a tool needs the `ToolContext` that only `ToolCore.run` builds, so the shell calls the tool and reads `data` instead of a second entry point into the core. Parsing formatter text back (the spike) breaks on names with spaces in labels and drops the line text the ranking needs. Alternative: keep parsing; rejected, it is fragile and hides data.
- **Ranking lives in the provider.** "Test file" and "exported" are language facts (CLAUDE.md rule). Add an optional `LanguageProvider.symbolTier(entry)` returning 1, 2 or 3. The TS provider: tier 3 for its existing spec-file rule (`*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`); tier 1 for a top-level entry whose declaration line starts with `export`; tier 2 otherwise. `export { a }` lists and barrels are not followed: such a name lands in tier 2 and is listed after the tier 1 matches. The tier is used for the list order only. Python and Java get no hook: every match is tier 2, and the list is ordered by path and line. Alternative: rank by reference count; rejected, it costs one references call per candidate.
- **No pick (user decision 1, 2026-12-04).** groot never chooses among several matches, for any command: one match runs, several matches print the ranked list, exit 2. The agent knows the task and chooses; this is the same principle as "apply only what the server returns". The ranking only orders the list. On the S16 hono names: `compose` (1 match) runs; `HonoRequest`, `parseBody`, `mergePath` and `Context` list, with the exported matches first.
- **List format.** A header line `<n> matches for "<name>"; run one:`, then the ready commands, then the count line. The header says why there is no answer and that the lines are commands.
- **List size 5.** Enough for every S16 name except `Context`, whose 5 lines show all 4 non-test matches first. One count line says how many are in tests and how to narrow with a file. Alternative: a flag to list all; rejected, `groot symbols <name> --limit N` already does that.
- **File without line.** Declarations in the file come from the structured symbol search filtered to the file. Built without the outline step: a declaration the search does not list (a local) is found by the next step anyway, because a word match on it resolves to itself. Else: word matches in the file, in order, at most 20; ask the server for the definition at each, keep the ones that resolve. When all resolved matches point to one definition, that is the one match. When they point to more than one definition, the definitions are listed (exit 2), for every command. A comment or string never resolves, so the spike's "first text match" bug is gone, with no comment syntax in the shell.
- **Flags.** Any argument starting with `-` (longer than `-`) is a flag; a per-command allow list rejects the rest. `--offset` and `--limit` on `refs` map to the tool's arguments, so the hint `offset=30` in the tool text works as `--offset=30`. The tool text keeps MCP argument names and notes that name MCP tools (for example "check with lsp_diagnostics"); changing them would change MCP output. The help has one line: "a hint `x=N` in an answer is the flag `--x=N`".
- **One error line.** The shell sets the logger to `off` unless `GROOT_LOG` is set (the spike used `error`, which printed the core's "tool outline failed" line too). The shell checks that a given file exists before the call and reports the path as typed, so errors carry no absolute paths.
- **Closed pipe (found while building).** `groot refs x | head` crashed with an EPIPE stack trace when the reader closed first. The Node runtime adapter's `writeStdout` (used only by the shell) now ignores EPIPE on stdout; a bin test covers it.
- **`mv`.** Calls `lsp_move_file` with `file`, `newPath` and `dryRun`; paths relative to the working directory. Its refusals are tool errors: first line on stderr, exit 1. No extra rules on top of the tool.
- **`--version`** prints `groot <version>`: a one-line install check for a user or an agent.
- **Instructions block shape (user decision 4, 2026-12-04).** The block follows the user's own text for the shell command: an intro line, one `` `example` - description `` line per usage form (with `mv` added, `instructions` left out), the exit code 2 line, `groot --help` last. Two lines are shorter than the user's text to stay under 350 tokens: `` `groot refs <name> <file>` or `<file>:<line>` `` and `` `groot mv <from> <to> --dry-run` - preview a file move ``. Built: 342 tokens; the budget test allows 350. The help uses the same `form - description` shape, 21 lines. The block as built:
- **Instructions block.** Source next to the MCP block in `src/guide.ts` (`SHELL_INSTRUCTION_LINES`), rendered by `renderShellInstructions()`. `scripts/gen-skill.ts` writes `skills/groot/shell-instructions.md`; the package already ships `skills/`. `groot instructions` prints the rendered string from the bundle (no file read). Why both a file and a command: after a global install the file sits deep in the npm prefix and a user does not know the path; `groot instructions >> AGENTS.md` is one line and always matches the installed version. The file is there for people who read the package or the repo.:

  ````md
  ## Code navigation: `groot` (on PATH)
  `groot`: TypeScript and JavaScript code navigation by a real language server. Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.
  - `groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)
  - `groot def <name> --no-body` - only where it is defined
  - `groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)
  - `groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places
  - `groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only
  - `groot symbols <query>` - find symbols by a part of the name
  - `groot rename <old> <new> --dry-run` - preview a rename in every file
  - `groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)
  - `groot mv <from> <to> --dry-run` - preview a file move
  - `groot mv <from> <to>` - move a file and update every import (instead of `git mv`)
  - Several matches: groot prints one ready command per match and exits with code 2; run the right one.
  - `groot --help` - all options
  ````

- **Installation.** README: `npm i -g groot-mcp` (or `bun add -g groot-mcp`) gives `groot-mcp` and `groot`; no install: `npx -y -p groot-mcp groot …` (about 0.3 s more per warm call) or `bunx -p groot-mcp groot …` (about 0.01 s more when warm). The block assumes `groot` on PATH. Bin name `groot` kept: no popular npm binary of that name (proposal, "Findings").
- **Fixture.** A new small fixture `shell` (TypeScript, with `.git` created by the test copy step) holds the ranking cases: one exported + one local name, two exported names, a name only in tests, a method and a function with one name, a comment before a declaration, an importer for `mv`. A second small fixture `plain-js` with a `jsconfig.json` checks JavaScript. The `monorepo` fixture stays as it is, so no existing golden moves.
- **Root rule stays** "nearest `.git`, else the working directory".
- **Speed check.** A script in `bench/` runs each command 5 times on a repo given by an environment variable, new process per call, and prints medians only. The repo is the user's large private TS repo; the result goes into `docs/project-context.md` as numbers and a file count, no name or path. Gate: report any median over 2 s; no daemon work in this item either way.

## Risks / Trade-offs

- [The name search takes the first 100 matches of the server's fuzzy search] → tsserver ranks exact names first; a name with more than 100 exact matches is listed partly. The list count line then undercounts.

- [A list costs one more call when the agent would accept the top match] → the list is short, ranked, and each line is a ready command; groot does not guess (user decision 1).
- [`export` by syntax misses re-export lists] → that name ranks tier 2; worst case it is listed after the tier 1 matches.
- [Plain JS with no config sees only loaded files] → not fixed here (proposal, decision 2: a separate fix `fix-plain-js-scope`). The shell adds nothing that hides it: "no symbol named" stays an error with `groot symbols` as the next step.
- [Tool text names MCP arguments and tools] → kept to leave MCP output unchanged; one help line maps `x=N` to `--x=N`.
- [Global `groot` and an `npx` MCP server can be different versions] → they share no state; `groot --version` shows which one runs.
- [Cold start per call on a large repo] → the speed check measures it; a daemon stays a later decision.
