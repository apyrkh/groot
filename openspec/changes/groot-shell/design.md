## Context

The spike (S16, PR #74) is on `main`: `src/groot.ts` (bin entry), `src/shell/shell.ts` (argument parsing, name resolution, dispatch), `src/boot.ts` (start-up shared with `src/cli.ts`), `test/shell.test.ts`. It calls `ToolCore.run` and prints the tool text. For names it parses the text of `lsp_workspace_symbol` back into entries. Each call starts the server, answers, and stops it (0.1 to 0.8 s cold on TypeScript, S16). See proposal.md for the why and the scope.

## Goals / Non-Goals

**Goals:** the spec in `specs/shell-command/spec.md`, on the spike's structure, with the least new code.

**Non-Goals:** a daemon or socket (decided: only after the dogfood rescan); new reading helpers; a shell form of `lsp_diagnostics`, `lsp_hover` or `symbol_brief` (`groot check` is D9 item 4); Python and Java tests or tuning; any change to MCP tool output.

## Decisions without the user

- **Structured symbol search, not parsed text.** Split `lsp_workspace_symbol` into a core function that returns entries (name, container, label, path, line, and the declaration line text) and the formatter. The MCP tool calls both, so its output stays byte-equal (existing goldens prove it). The shell calls only the first. Parsing formatter text back (the spike) breaks on names with spaces in labels and drops the line text the ranking needs. Alternative: keep parsing; rejected, it is fragile and hides data.
- **Ranking lives in the provider.** "Test file" and "exported" are language facts (CLAUDE.md rule). Add an optional `LanguageProvider.symbolTier(entry)` returning 1, 2 or 3. The TS provider: tier 3 for its existing spec-file rule (`*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`); tier 1 for a top-level entry whose declaration line starts with `export`; tier 2 otherwise. `export { a }` lists and barrels are not followed: such a name lands in tier 2, which can only make a read list instead of pick, or pick a tier 1 match over it (said in the pick line). Python and Java get no hook: every match is tier 2, so they never pick when names repeat. Alternative: rank by reference count; rejected, it costs one references call per candidate.
- **Pick rule.** Reads pick only when the best non-empty tier is 1 or 2 and holds exactly one match. Reasoning: a read that picks wrong costs one more call and some tokens, the same as the list costs every time, and the pick line shows the other commands. A rename never picks (trust rule: a write never guesses). On the S16 hono names: `compose` (1 match) runs, `HonoRequest` and `parseBody` pick, `mergePath` (two exported) and `Context` (4 exported) list.
- **Pick line on stdout**, first line, so it reaches an agent that reads only stdout and is locked by goldens. Exit 0, because there is an answer.
- **List size 5.** Enough for every S16 name except `Context`, whose 5 lines show all 4 non-test matches first. One count line says how many are in tests and how to narrow with a file. Alternative: a flag to list all; rejected, `groot symbols <name> --limit N` already does that.
- **File without line.** Declarations in the file come from the structured symbol search filtered to the file, else from the file's outline symbols. Else: word matches in the file, in order, at most 20; ask the server for the definition at each, keep the ones that resolve. Reads take the first. `rename` needs all resolved matches to point to one definition, else it lists them (exit 2). A comment or string never resolves, so the spike's "first text match" bug is gone, with no comment syntax in the shell.
- **Flags.** Any argument starting with `-` (longer than `-`) is a flag; a per-command allow list rejects the rest. `--offset` and `--limit` on `refs` map to the tool's arguments, so the hint `offset=30` in the tool text works as `--offset=30`. The tool text keeps MCP argument names and notes that name MCP tools (for example "check with lsp_diagnostics"); changing them would change MCP output. The help has one line: "a hint `x=N` in an answer is the flag `--x=N`".
- **One error line.** The shell sets the logger to `off` unless `GROOT_LOG` is set (the spike used `error`, which printed the core's "tool outline failed" line too). The shell checks that a given file exists before the call and reports the path as typed, so errors carry no absolute paths.
- **`mv`.** Calls `lsp_move_file` with `file`, `newPath` and `dryRun`; paths relative to the working directory. Its refusals are tool errors: first line on stderr, exit 1. No extra rules on top of the tool.
- **`--version`** prints `groot <version>`: a one-line install check for a user or an agent.
- **Instructions block.** Source next to the MCP block in `src/guide.ts` (`SHELL_INSTRUCTION_LINES`), rendered by `renderShellInstructions()`. `scripts/gen-skill.ts` writes `skills/groot/shell-instructions.md`; the package already ships `skills/`. `groot instructions` prints the rendered string from the bundle (no file read). Why both a file and a command: after a global install the file sits deep in the npm prefix and a user does not know the path; `groot instructions >> AGENTS.md` is one line and always matches the installed version. The file is there for people who read the package or the repo. Starting text (from S16, plus `mv`):

  ````md
  ## Code navigation: `groot` (on PATH)
  When you know a symbol name, use `groot` on code instead of text search:
  - `groot refs <name>`: every use with its enclosing function.
  - `groot def <name>`: its source, not the whole file.
  - `groot rename <old> <new>`: renames the real symbol in every file.
  - `groot mv <from> <to>`: moves a file and updates its imports.
  - `groot outline <file>`, `groot symbols <query>`: what a file holds, find by name.
  - Exit 2: several matches; run one printed command. `groot --help` for more.
  ````

- **Installation.** README: `npm i -g groot-mcp` (or `bun add -g groot-mcp`) gives `groot-mcp` and `groot`; no install: `npx -y -p groot-mcp groot …` (about 0.3 s more per warm call) or `bunx -p groot-mcp groot …` (about 0.01 s more when warm). The block assumes `groot` on PATH. Bin name `groot` kept: no popular npm binary of that name (proposal, "Findings").
- **Fixture.** A new small fixture `shell` (TypeScript, with `.git` created by the test copy step) holds the ranking cases: one exported + one local name, two exported names, a name only in tests, a method and a function with one name, a comment before a declaration, an importer for `mv`. A second small fixture `plain-js` with a `jsconfig.json` checks JavaScript. The `monorepo` fixture stays as it is, so no existing golden moves.
- **Root rule stays** "nearest `.git`, else the working directory".
- **Speed check.** A script in `bench/` runs each command 5 times on a repo given by an environment variable, new process per call, and prints medians only. The repo is the user's large private TS repo; the result goes into `docs/project-context.md` as numbers and a file count, no name or path. Gate: report any median over 2 s; no daemon work in this item either way.

## Risks / Trade-offs

- [A pick reads the wrong symbol] → the pick line names it and gives the other commands; only reads pick; a rename lists.
- [`export` by syntax misses re-export lists] → that name ranks tier 2; worst case a read lists or picks the tier 1 match and says so.
- [Plain JS with no config sees only loaded files] → not fixed here (proposal, open question 2). The shell adds nothing that hides it: "no symbol named" stays an error with `groot symbols` as the next step.
- [Tool text names MCP arguments and tools] → kept to leave MCP output unchanged; one help line maps `x=N` to `--x=N`.
- [Global `groot` and an `npx` MCP server can be different versions] → they share no state; `groot --version` shows which one runs.
- [Cold start per call on a large repo] → the speed check measures it; a daemon stays a later decision.
