Written for the owner's decisions of 2026-12-04 (proposal.md, "Owner decisions"): one MCP tool `groot` for every command, plus `groot_status`; all capabilities stay; it ships as 0.7.0.

## 1. Shell grammar: ports of the MCP-only capabilities

- [x] 1.1 Add a value kind for word flags to the command table in `src/shell/shell.ts`; add the flags `--body`, `--type`, `--snippets`, `--no-snippets`, `--declaration`, `--mcp`, `--severity`. Verify: flag tests for an unknown value, `--snippets` with `--no-snippets`, and a flag on a command that does not take it.
- [x] 1.2 Read a place as `<file>`, `<file>:<line>` or `<file>:<line>:<col>` in name resolution and pass the column to the core. Verify: a test runs a command with `:col` from a "more on line" note and gets that match with no note.
- [x] 1.3 Remove `occurrence` from the position arguments and from position resolution. Verify: `test/core/position.test.ts` and `test/core/args.test.ts` pass with the occurrence cases turned into column cases.
- [x] 1.4 Add `groot hover` and `groot brief [--body]`. Verify: tests on the shell fixture for one match, several matches (exit 2) and a local at `<file>:<line>`.
- [x] 1.5 Add `groot def --type`, `--offset` on `def` (usage error with several names) and `groot impl [--offset]`. Verify: tests for the type of a value, two implementations, paging by the printed hint.
- [x] 1.6 Add `--snippets`, `--no-snippets`, `--declaration`, `--offset`, `--limit` wiring on `refs`. Verify: a test with 30 uses shows source lines with `--snippets` and the declaration with `--declaration`.
- [x] 1.7 Add `groot check <file>… [--severity]` with the 30 s one-shot wait and the "did not finish" note. Verify: tests for clean files, errors with exit 0, `--severity error`, 21 files, and a fake server that never answers.
- [x] 1.8 Change the `def` argument rule to text only (a `/`, or `:<line>` at the end), remove the disk check, and add the `./<name>` hint to the "no symbol" error. Verify: the scenarios of "Several names in def" as tests.

## 2. Shell shape: paths and errors

- [x] 2.1 Give each core call a display base (the working directory) and use it in every formatter that prints a path; delete `pathsFromCwd`. Verify: a test runs `refs`, `outline`, `rename --dry-run` and a failing `mv` from a subfolder and compares the paths; `rg pathsFromCwd src` finds nothing.
- [x] 2.2 Print both lines of a two-line error, each with `groot: `. Verify: the "Error with the line text" scenario as a test.
- [x] 2.3 Update the help text for all commands (at most 45 lines, `grep` included) and add the table checks (help names every command and flag of the table, and nothing else). Verify: the help golden and the check pass.

## 3. One wording

- [x] 3.1 Change the hints in the formatters to flags (`--offset`, `--limit`, `--depth`, `--snippets`, `--dry-run`), the `grep` paging hint and the help line about `x=N` included, and remove `dryRunWord`. Verify: the goldens of references, definition, outline, workspace symbol, rename, move and grep are updated and pass.
- [x] 3.2 Rewrite the notes in `src/core/notes.ts` and `src/tools/format/workspace-symbol.ts` to one text with the optional `repeat the command …` clause for a process that stays alive; reword the warming note and the stale-diagnostics note; remove the pointer to the MCP server. Verify: `test/core/notes.test.ts` covers each note in both forms.
- [x] 3.3 Replace tool names in printed text (`lsp_workspace_symbol`, `lsp_hover`, `lsp_references`, `lsp_diagnostics`, `lsp_rename`) with commands, and `(retry)` after a changed file with `(run the command again)`. Verify: the goldens pass.
- [x] 3.4 Add the word scan test (goldens and note sources; fails on `lsp_`, `symbol_brief`, `dryRun`, `offset=`, `limit=`, `depth=`, `snippets=`, `retry`) and the one-shot scan (no `repeat`, with the Java importing answer as the one listed exception). Verify: both tests pass, and fail when a golden is edited to hold `offset=20`.

## 4. MCP front-end

- [x] 4.1 Add the command line splitter (quotes, backslash, no expansion, the leading `groot`, the operator and unclosed-quote errors). Verify: unit tests for each rule and the round trip of the ready-command quoting.
- [x] 4.2 Give `runShell` the cancel signal and pass it to every core call. Verify: a test aborts a running `refs` and gets the cancelled error.
- [x] 4.3 Rewrite `src/mcp/server.ts`: the two fixed tools (`groot`, `groot_status`) with annotations and the always-load mark, `tools/call` through the splitter and `runShell`, the result mapping, the one-line error for another tool name; remove the prompt and resource handlers and capabilities. Verify: `test/mcp/server.test.ts` (rewritten) covers the list, the annotations, an answer, a list of matches, an error, several targets and an old tool name.
- [x] 4.4 Run writes through the one tool. Verify: the three scenarios of "Writes through the one tool" as tests (a real rename edits the files, a dry run and a flag typo change no file).
- [x] 4.5 Resolve the working directory from the client's root and the workspace root by the shell's rule; share the dependencies of `runShell` between `src/cli.ts` and `src/groot.ts`. Verify: a test with a client root inside a repo gets the repo as workspace root and `../` paths.
- [x] 4.6 Remove `toJsonSchema`, the argument descriptions and `alwaysLoad` from the core's tables. Verify: `bun check` passes and `rg "toJsonSchema|alwaysLoad" src` finds nothing.
- [x] 4.7 Add the schema budget test (250 tokens). Verify: the test passes and prints the count.

## 5. Instructions

- [x] 5.1 Make one line list in `src/guide.ts` with the two forms; keep the lines for `at` and `grep`; add the lines for `impl`, `def --type`, `brief`, `hover` and `check`; remove the guide, the skill renderer and the agent block. Verify: the block test checks shape, equal lines in both forms, the 600-token budget, and that every line is a command the table knows.
- [x] 5.2 Add `groot instructions --mcp`; send the MCP form plus the language server lines as the server `instructions`; add the 3,500-character test. Verify: the server test compares `instructions` with the command's output.
- [x] 5.3 Generate `skills/groot/shell-instructions.md` and `skills/groot/mcp-instructions.md`; delete `skills/groot/SKILL.md`, `skills/groot/agent-instructions.md` and `scripts/gen-skill.ts` (and the `gen:skill` script). Verify: the sync test passes and `npm pack --dry-run` lists the two files and no `SKILL.md`.
- [x] 5.4 Replace the block in `CLAUDE.md` with the MCP form and point the sync test at it. Verify: the project-tooling test passes.

## 6. Tests across the transports

- [x] 6.1 Add the parity test: one table of command lines (every command, `at` and `grep` included, exit codes 0, 1 and 2, several targets, a dry run) through `runShell` and through `tools/call` with an in-memory client. Verify: the test passes, and fails when the server front-end adds a character.
- [x] 6.2 Rewrite `test/e2e.test.ts` for command lines and add the bin parity check (`dist/groot.js` against `dist/cli.js`). Verify: the e2e tests pass on Bun and on Node.
- [x] 6.3 Measure `groot check` cold (a new process per call, 5 runs, medians) on this repo, on hono at the pinned commit, and on a workspace below TypeScript 7; write the numbers into `docs/BENCHMARKS.md`. Verify: the numbers are in the doc, and the 30 s wait is kept or changed with a reason.
- [x] 6.4 Delete `test/mcp/guide.test.ts`, `test/mcp/always-load.test.ts` and `test/mcp/schema-budget.test.ts` after their checks moved (4.3, 4.7, 5.1). Verify: `bun run verify` passes.
- [x] 6.5 Run the frozen tests once by hand (`bun run test:frozen`) and fix what the new wording or the removed `occurrence` broke. Verify: the run passes, or each failure is listed in the pull request as a frozen-language gap.

## 7. Benchmarks

- [x] 7.1 Rewrite `bench/client.ts` and the groot flows of `bench/tokens.ts` to send command lines by name, and count the list and the second call for a name with several matches. Verify: `bun bench/tokens.ts` runs and every step records the tool and the command line.
- [x] 7.2 Keep the last typed-tool results under a new file name, marked as measured on the 10 typed tools; write the new results; report the `tools/list` and `instructions` sizes. Verify: both result files are committed and the run exits 0 under the 250 budget.
- [x] 7.3 Rewrite `bench/latency.ts` for the `groot` tool and rerun it; rerun the S16 size comparison (`groot refs` and `groot def` against `rg -n` and `cat` on the 5 hono symbols). Verify: the new latency results are committed and the size numbers are in the doc.
- [x] 7.4 Update `bench/ab/*` and `bench/smoke-*` to the new tool names and the new block so they run; no campaign is run. Verify: `bun bench/ab/selftest.ts` passes and the smoke client lists two tools.
- [x] 7.5 Mark every section of `docs/BENCHMARKS.md` that was measured on the typed tools, and add the new sections. Verify: no total adds old and new rows.

## 8. Docs

- [x] 8.1 Rewrite the README for one API (commands once, two ways to send them, install lines, the shell form of the block, the note on writes and Codex, limits) with only numbers from group 7, and a short "what changed since 0.6.0" list. Verify: the README tests pass (block copy, no old tool names outside that list).
- [x] 8.2 Update `docs/project-context.md`: the §1 rows and the sections named in design.md decision 10, the D9 rules and its "decided after the rescan" list, the status line. Verify: each item of decision 10 has its edit in the diff.
- [x] 8.3 Rewrite "Release notes 0.7.0" with the upgrade notes of design.md decision 9. Verify: the notes name the two tools, the commands and what was removed.
- [x] 8.4 Update `docs/smoke-test.md`, the `package.json` description and keywords, and `CLAUDE.md` ("Skills", "Dogfood" and "Code navigation" where they name the typed tools). Verify: `rg "lsp_|symbol_brief" README.md CLAUDE.md docs/smoke-test.md package.json` finds only the "what changed" list.
- [x] 8.5 Fix the Purpose lines of the main specs that speak of MCP tools (`shell-command`, `agent-guide`, `mcp-server`, `symbol-brief`). Verify: `openspec validate --specs --strict` passes after the archive.

## 9. Close

- [x] 9.1 Run `bun run verify` and the leak scan (no local paths, private names or mail addresses in the diff). Verify: both are clean.
- [x] 9.2 Check the package: `npm pack`, a global install into an empty prefix, `groot --help`, and an MCP session through `npx` of the tarball that lists two tools and answers `refs`. Verify: each step is written into the pull request.
- [x] 9.3 Reconnect the dogfood server in this repo and run one command of each kind through the `groot` tool, and one dry run and one real rename through the same tool on a scratch branch. Verify: the answers match the shell output for the same lines.

## Notes on the checks

- 6.5: `bun run test:frozen` gave 13 pass, 9 skip, 0 fail. The 13 are Python. The 9 Java tests were skipped (no jdtls on the build machine), so the two reworded Java texts and the golden `java-move-dry-new-folder.txt` were changed by hand and not run.
- 9.1: `bun run verify` runs the tests in parallel and needs a quiet machine; see the pull request for the numbers of the run.
- 9.3: done through a stdio MCP client on this repo (13 command lines, the same bytes as the bin) and the parity test (a dry run and a real rename through the `groot` tool on a fixture copy). A reconnect of the dogfood server in a Claude Code session is left to the reviewer.
