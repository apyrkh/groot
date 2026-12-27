# groot — Project Context

> **Status:** 0.14.0 is published (2026-12-27). Every item of D11 but the rescan (item 5) is built.
> This file is the single source of project context for humans and agents: the vision, the locked decisions, the current build order and the roadmap. Finished plans and spike results are in [history](history/README.md), release notes in [CHANGELOG.md](../CHANGELOG.md).
> **Current build order: D11.** Part B is the roadmap after it: a proposed order, nothing in it is locked.
> A name such as A5, C8, D9 or S16 that is not in this file is a section in [history](history/README.md).
> **Judgement reset (2026-12-04):** the verdicts on groot's value from spikes S13-S18, from the D7 and D8 A/B tasks and from the session scans are provisional, not decisions. The numbers stay. Read "Judgement reset (2026-12-04)" in [history/v0.7.md](history/v0.7.md) (D9) before you use them.

---

## 0. One-liner

`groot` is low-token **code navigation by a real language server** for CLI coding agents.
It has one API, a command line (`groot refs <name>`), sent in a shell, backed by real language servers (changed by `shell-only`, 2026-12-10; before: sent in a shell or over MCP, "one root interface"). The MCP server is removed, and the package is `@apyrkh/groot` (before: `groot-mcp`).

### Who it is for

- **Primary users:** CLI coding agents (Claude Code, Codex CLI, Gemini CLI, Cursor agent, and others) running in a local repo.
- **Secondary users:** the humans who install it with one line (`bunx @apyrkh/groot` / `npx -y @apyrkh/groot`).

### Why it wins (positioning)

- **Works for any agent with a shell.** Claude Code's built-in `LSP` tool only works inside Claude Code; groot is a shell command that any agent can call (changed by `shell-only`, 2026-12-10; before: "works with any MCP client").
- **Fewest tokens per answer.** Compact plain-text output, grouped and truncated with counts. Competitors return raw JSON or full source.
- **Agent-friendly addressing.** By name. A place (`<file>[:<line>[:<col>]]`) only when groot lists several matches; `at <file>:<line>` for a line. (Until `mcp-sync`: `file + line + symbol`.)
- **Zero-config for TS/JS.** It uses the project's TypeScript when it can and falls back to a bundled server.
- **Small, stable tool surface.** Serena has a large surface that clashes with other servers' tool names. groot has one command line and no MCP tools; the surface that grows is the command list (changed by `shell-only`, 2026-12-10: "small command surface"; before: "small, stable tool surface", with two MCP tools).

### Landscape (for reference)

- **Serena:** 40+ languages, symbol-level editing, Python, large tool surface.
- **cclsp:** multi-language, retries line/column combinations, rename with `dry_run`. It reports "not found" while the server is still indexing, and pylsp degrades over time.
- **mcp-language-server:** `definition` returns full source. One language server per process. Beta.
- **Claude Code `LSP` tool:** plugin-based, works only in Claude Code.

---

## 1. Locked decisions

| Topic | Decision |
|---|---|
| Positioning | A shell command for agents, tested first on Claude Code (changed by `shell-only`, 2026-12-10; before: client-agnostic MCP). The main KPI is safe refactors and precise answers; tokens are second. Some extra tokens are fine when they buy precision (the user's decision, 2026-12-02, after the `ab-test` data). All capabilities stay, as commands (`mcp-sync`, 2026-12-04; before: "all tools stay"); the README leads with refactors and claims token savings only where measured (A/B rerun: renames and multi-site callers) or for tool output, never for small lookups (user, 2026-12-02). A number measured on the 10 typed tools is history, not a claim. Old KPI until then: fewest tokens per answer |
| Target | groot does not try to beat `rg`/`tsc` on tiny repos: there, built-in CLI tools are faster and cheaper. It pays off on medium and large repos with path aliases, barrel re-exports, overloaded names and multi-file refactors. Keep formatting and heuristics simple and tune them for those cases; never add tricks to save a few tokens on tiny outputs |
| Symbol addressing | By name; a place (`<file>[:<line>[:<col>]]`) when groot lists several matches; `at <file>:<line>` for a line. groot never picks among several matches (changed by `mcp-sync`, 2026-12-04; before: `file + line + symbol`, optional `column` / `occurrence`). One exception (from `trust-fixes` `declaration-first`, owner's decision 2026-12-10; before: no exception): when the matches are exactly one top-level declaration and the rest are only members (properties, methods), groot answers with the declaration (exported, outside tests) and adds a note with the members and their ready commands. Two top-level matches stay a list. Evidence: agents chose the declaration 14 of 14 times |
| `rename` | Applies edits to disk and returns a compact summary. `--dry-run` previews (changed by `shell-only`, 2026-12-10; before: the same over MCP, through the one `groot` tool; before `mcp-sync`: the tool `lsp_rename` with `dryRun: true`) |
| LSP binary | Project's server first (`node_modules/.bin`, PATH), then the bundled default |
| Default TS engine | `typescript-language-server` (proposed, confirmed by spike S1). From v0.2, `tsgo` for workspaces with `typescript@>=7` (S4, C8 `tsgo-engine`). From v0.6 (decided 2026-12-03, S9, D7 `tsgo-default`): `tsgo` on every workspace, from a bundled TypeScript 7 when the workspace has none; on a workspace below TS 7, diagnostics come from `typescript-language-server` with the workspace TypeScript, and a config with an option TS 7 removed gets `typescript-language-server`. `GROOT_TS_ENGINE=ts-ls` is the way back |
| Language | TypeScript strict, Bun-first, Node fallback via a runtime adapter |
| Distribution | npm package with `bin`. Runs via `bunx` and `npx` |
| Package | `@apyrkh/groot`, repo `apyrkh/groot`, command `groot` unchanged (owner's decision and change `shell-only`, 2026-12-10; before: package `groot-mcp`, repo `apyrkh/groot-mcp`). The first publish of the scoped package needs `npm publish --access public` |
| Output | Plain text, not JSON. 1-based `line:col`. Paths relative to the working directory; a path outside the workspace root is absolute (changed by `mcp-sync`; before: relative to the workspace root; changed by `shell-only`, 2026-12-10: "(over MCP: the client's root)" is dropped) |
| Scope from D9 | Decided 2026-12-04 (D9): TypeScript and JavaScript only; Python and Java were frozen, and on 2026-12-05 removed by the owner's decision (D10 item 7). CSS, HTML and JSON get structure only (`outline`, `at`, `grep`; D10 item 4). The command line is the one API, and the shell is the only way to send it (changed by `shell-only`, 2026-12-10; before: the MCP server took the same command lines through one tool, `groot`, by `mcp-sync`, 2026-12-04; before that: "new features go to the `groot` shell command; the MCP server stays as it is"). This reopens the line "the CLI is not planned" by the user's decision, and replaces the D7/D8 language rules. See D9 |
| Logging | `stderr` for logs; `stdout` carries only the answer (changed by `shell-only`, 2026-12-10; before: `stdout` reserved for MCP JSON-RPC) |
| Languages | TypeScript and JavaScript only for now; CSS, HTML and JSON keep their structure commands (owner's decision, 2026-12-10). A shell command starts a fresh language server on every call, so a language fits only when its server answers a cold call in about 1-2 s; a slower server needs a daemon decision first |

---

## D11. After D10 — one shell product, then fixes from real use (agreed 2026-12-10)

The evidence is the usage scan of 2026-12-10 (see D10 item 8): agents call groot in the shell (860 commands against 3 MCP calls), groot covers about 11% of TS/JS navigation and the share fell from 18% to about 4%, and the fallbacks to `cat`, `sed` and `rg` have concrete causes. Speed is fine (median 0.3 s, no crashes), so no daemon.

The owner's decisions of 2026-12-10:

- Remove the MCP server, and rename the package to `@apyrkh/groot` (repo `apyrkh/groot`, command `groot` unchanged). The edits to the locked rows in §1 were marked in place as planned; they are final since `shell-only` (built 2026-12-10).
- "Declaration first": when the matches are one top-level declaration and the rest are only members, groot answers with the declaration. This narrows "groot never picks among several matches" in §1 (Symbol addressing). Two top-level matches stay a list.
- The order below.
- The guiding idea (2026-12-10, with `fit-habits`): `sed` and `rg` are not the enemy. groot is for navigation: it finds the place and gives exact line ranges, and the agent may then read exactly those lines with `sed -n`, or search in one file with `rg`. What groot removes is the guess: a whole-file `cat` to find one function, `rg -A20` with a guessed length, `rg Name` that matches text and not the symbol, and listing exports and tests by hand.

Goal: one clear product (a shell command for agents), fewer reasons to fall back, and numbers to check it: share of navigation, fallback rate after a list, re-reads after `outline`.

Rules for this build order:

- The same as A8: one item is one OpenSpec change on a branch with the same name, one pull request.
- If Part B changes, change this list in the same pull request.
- No private project name, local path or email goes into the repo.
- If `check` with the test config (item 3) has no clean way, it ships with the fallback line and does not block the rest.

Items:

1. `d11-baseline` (needs: —) — keep the evidence and write the plan. `bench/usage-scan.ts` counts per command (calls, calls piped into `head`, `tail`, `rg` or `grep`, calls with `2>/dev/null`), the share of TS/JS navigation (read-like, search-like, check-like, in total and per day), "several matches" lists and what the next calls do, same-file reads after a groot call, and the duration of groot-only calls; `--project` accepts the old and the new folder name. This file: D11, D10 item 8 closed, the §1 edits marked as planned. Bench and docs only. Done when: the scan prints these counts and nothing else (no paths, prompts or project names); the same period run through it matches the baseline in D10 item 8 within a few units; the docs name D11 as the current build order.
2. `shell-only` (needs: 1) — one product, released as 0.9.0. **Built 2026-12-10 (OpenSpec change `shell-only`); not published: the owner decided on 2026-12-10 that 0.10.0 (after items 3 and 4) is the first published version, so the owner's steps below apply to 0.10.0.** As built, two points differ from the plan below (see the change's design): `SERVER_LOAD` stays with the other long-lived code for the later cleanup, and `bench/latency.ts` was deleted, not ported (`bench/shell-speed.ts` measures the shell).
   - Remove the MCP front end: `src/cli.ts`, `src/mcp/`, `src/shell/split.ts`, `src/core/present.ts`, the MCP form in `src/guide.ts`, the `--mcp` flag, `SERVER_LOAD` in `src/core/budget.ts`, `skills/groot/mcp-instructions.md`, `.mcp.json`, the `groot-mcp` bin and the `@modelcontextprotocol/sdk` dependency; their tests (`test/mcp/`, `test/e2e.test.ts`, the SDK cases in the lint and architecture tests). In `bench/`, move what the shell still needs out of `bench/client.ts`, port `latency.ts` and `tokens.ts` to the shell runner, and delete what only measures MCP. In `CLAUDE.md`, the dogfood block becomes the shell form and the "stdout only for JSON-RPC" rule goes. `src/core/registry.ts` stays; the long-lived branches (`oneShot` flags, idle and evict logic) go in a later cleanup.
   - Rename the package to `@apyrkh/groot` (repo `apyrkh/groot`, command `groot`). Change: `package.json`, `README.md`, `CLAUDE.md` title, the few lines in `src/` that carry the name (log prefix, client info, reinstall messages, the first line of `groot status`), the status goldens, `bench/` (the smoke-install tarball is `apyrkh-groot-*.tgz`), `openspec/specs/`, `docs/`, `.claude/skills/dev*`. Leave as history: archived changes, old release notes, `spikes/`, `bench/results/`. The repo is renamed on GitHub right before this pull request; old links redirect.
   - Rewrite the §1 rows marked "planned, from `shell-only`" as done. Version 0.9.0 and release notes.
   - Done when: `rg -i "modelcontextprotocol|mcp" src test package.json` shows only history notes; `groot def`, `refs`, `check`, `grep` and `outline` work on this repo from `dist/groot.js`; `bench/smoke-install.sh` passes with the new tarball.
   - The owner's steps: `npm login`, then `npm publish --access public` (the scope `@apyrkh` is the owner's; if the publish is refused, the fallback name is `groot-nav`); after 0.9.0 works from an empty folder, `npm deprecate groot-mcp "Renamed to @apyrkh/groot"`; `bun remove -g groot-mcp && bun add -g @apyrkh/groot`; last, with no Claude session open, rename the local folder and move the Claude project folder to the new name, so memory and history stay. After the publish, `npx -y @apyrkh/groot --version` and `bunx @apyrkh/groot --version` work from an empty folder.
3. `trust-fixes` (needs: 2) — fewer false and doubled answers. Four parts. **Built 2026-12-10 (OpenSpec change `trust-fixes`, PR #121); released in 0.10.0.**
   - `same-symbol-once`: from a git worktree, a workspace-package symbol is listed twice (the worktree file and `../../…` in the main checkout). Reproduce it in a fixture (a worktree without its own `node_modules`), then in `resolveName` drop a candidate outside the workspace root when the same relative file and line exist inside it.
   - `declaration-first`: when the matches are exactly one top-level declaration and the rest are members with the same name, answer the declaration and add one note line with the members and their ready commands. Evidence: agents picked the declaration 14 of 14 times.
   - `check-test-config`: a test file owned only by a sibling `tsconfig.test.json` gets false errors. Find the owner with the existing helpers (`isolatedTsDirs`, `compile().owns`) and make each engine use that config. Fallback if that is not possible: one honest line instead of the false errors.
   - `small-traps`: the body is cut only when more than about 20 lines would be hidden; `grep` with `\|` and no hits says that `|` is the alternation here; known foreign flags (`--include`, `--exclude`, `-g`, `--glob`, `--no-tests`, `def --body`) get an answer with the groot way, not only "unknown flag".
   - Done when: each part has a fixture that fails before and passes after (worktree duplicate, function plus property, separate test tsconfig, `\|` pattern, 65-line body).
4. `fit-habits` (needs: 3) — fit groot to how agents really work, released as 0.10.0. **Built 2026-12-10 (OpenSpec change `fit-habits`); npm publish is the owner's step (the steps of item 2).** As built (see the change's design): no folder form for `outline` (owner), and a line-range audit of every reading command.
   - `at-window`: when the enclosing symbol is longer than the body cap, print its header line and a window around the asked line. Evidence: about 1,560 `sed -n` windows against 25 `at` calls.
   - `outline-exports`: mark exported symbols; accept several files (owner, 2026-12-10: no folder form; a shell glob gives the files).
   - `outline-tests`: for test files, list `describe` and `test` titles with line numbers. The proposal picks the way (the language server does not list calls; a TS grammar for tree-sitter is the heavy option).
   - `instructions-v2`: an instructions block that follows the guiding idea, with swaps that remove a guess (a whole-file `cat` becomes `groot outline`, then a read of the named lines; `rg -n X -A20 file` becomes `groot def X`; `rg "^export" file` becomes `groot outline file --exports`; listing tests becomes `groot outline x.test.ts`; `rg Name src` for uses becomes `groot refs Name`), one line with the idea (every answer has line ranges: read exactly those lines, not the whole file), "output is already capped, no `| head`", "tests are left out of `grep` unless `--tests`", and `;` to chain commands. No swap for `sed -n` range reads. Changed by the owner on 2026-12-10: every command stays in the block, also `brief`, `hover` and `impl` (before: they leave the block), and the block stays about the same size, within its budget (before: shorter). Then the groot block in the owner's global `CLAUDE.md` is updated (it stays out of the dotfiles repo).
   - `line-ranges`: every reading command gives `file:line` or a line range that an agent can pass to `sed -n`.
   - Version 0.10.0 and release notes.
   - Done when: each part has a test or a golden that locks it; `FORCE_COLOR=1 bun run verify` is green; the instructions block is within its budget and a test compares it with the committed files.
5. `rescan` (needs: 4 published, and at least 3 working days of real use with the new version) — no change, a scan run: `bun bench/usage-scan.ts --since …` on the new sessions, with the same rules as the baseline. Compare with the baseline in D10 item 8 (TS script): share of navigation 11%, "several matches" lists after which the agent fell back to hand reads (47 of 109 in the scratch scan; 42 by hand and 33 nothing related of 108 in the TS script), same-file read after `outline` 53%. Done when: the numbers are written here and the next order is planned from them, including the cleanup of long-lived code.
   - **First run, 2026-12-12** (sessions from 2026-12-10T21:57Z to 2026-12-12, groot 0.10.x, one usage project, 56 agents, 1,804 tool calls). It showed where answers made agents guess or fall back to `rg`, `sed` and `cat`: `outline` gave only start lines, and in about 8 cases agents guessed the end of a symbol and read overlapping `sed` ranges; `outline` of `.tsx` files was noisy (105 entries for an 803-line component file, 170 for another; one agent cut it with `| head -40`, two switched to `--exports`), because an arrow component with typed, destructured props was not seen as a function and a style object listed every key; `groot brief A B` answered only `file not found: B`; the most common habit is `rg -n X file`, then `sed -n a,bp file` (about 360 of 518 range reads start near a line that an earlier `rg` printed). These fixes are item 6. The full comparison with the baseline waits for more days of use.
6. `usage-fixes` (needs: the first run of item 5) — the fixes from that run, released as 0.11.0. **Built 2026-12-12 (OpenSpec change `usage-fixes`); npm publish is the owner's step.** `outline` prints `<line>-<end>` for a multi-line symbol; a `const` whose value is a function with a long or nested parameter list is labelled `function`; more than 10 properties under a variable are one entry; `brief` takes several names; `refs`, `impl`, `hover` and `rename` say they take one name; the instructions name the `rg -n`, then `sed -n` habit.
7. `several-names` (needs: 6; added 2026-12-15 by the owner) — `refs`, `impl` and `hover` take several names, read as `def` reads them; only `rename` stays one name. Released as 0.12.0. Evidence: in a sprint of the second usage project (2026-12-14 to 2026-12-15) the one failed groot call was `groot refs FrameCounter hasFrameFlag`; `def` and `brief` already take several names, so the agent expected the same form. The owner chose one rule for every reading command with a name. **Built 2026-12-15 (OpenSpec change `several-names`); npm publish is the owner's step.**
   - Done when: each scenario of "Several names in refs, impl and hover" has a shell test; the `def` and `brief` tests pass unchanged; `bun run verify` is green.
8. `check-fixes` (needs: 7; added 2026-12-17 by the owner) — small fixes from the second usage project on 0.12.0, released as 0.13.0. Evidence: 7 `check` calls failed on the limit of 20 files, all from shell globs; `check` said clean, then `tsc` found errors in test files that import the checked file. `check` takes any number of files and waits once per batch (20 files below TypeScript 7: 11 s before, about 2 s after); its answer ends with a note that importers were not checked (groot does not copy `tsc`: a first version that checked importers was dropped by the owner, see the change's design); `def --no-body` gives the line range and the whole signature; `grep` prints a one-line top-level statement once. **Built 2026-12-17 (OpenSpec change `check-fixes`); npm publish is the owner's step.**
9. `test-each-outline` (needs: 8; added 2026-12-27 by the owner) — table and conditional tests in the outline, released as 0.14.0. Evidence: in a usage project on 0.13.0, `outline` of a test file hid 3 of its 7 tests, all `test.each`, with no note; the project has about 250 such calls, and 15% of its plain titles are cut at 100 characters. `outline`, `at` and `grep` name `test.each`, `describe.each`, `skipIf` and the like, with the range of the whole call; titles are cut at 300 characters. **Built 2026-12-27 (OpenSpec change `test-each-outline`); npm publish is the owner's step.**
   - Done when: each scenario of "Test calls in the outline" has a test on both engines; `bun run verify` is green.

Not in D11: a daemon, a `-C <dir>` flag, support for `node_modules` sources, Markdown or i18n tables, a change of the command name.

---

# PART B — Roadmap after v0.7: groot for full-stack web on the JS/TS stack (proposed 2026-12-05, not locked)

This part replaces the earlier "Future Vision" (v0.2 to v1.0+ ideas and the gated note on a shared daemon) and the list "Ideas under consideration" in D9. Both were removed on 2026-12-05 and are in the git history. Older parts still refer to "the gated note in Part B"; that note is gone, and spike S16 (D8) found that no daemon is needed.

**D11 (2026-12-10) replaces what is left of this order.** D10 built steps 1-6. The usage scan of 2026-12-10 closed the usage day (D10 item 8) and gave the next order: D11. "Candidates" and "Not planned now" stay as they are.

**Status: a proposed order with its evidence. Not locked.** The build order for it is D10. Each step still gets its own proposal and the owner's "go". The real-usage day and the rescan (D10 item 8) come after the scope is built and can change what follows.

## Goal

Make groot ready for full-stack web work on the JS/TS stack: TypeScript, TSX, and the CSS, HTML and JSON files around them.

## The view

groot is a layer on top of standard LSP. A language server answers small editor questions: one position, one request, raw data. groot composes standard requests into one answer shaped for a model (`brief` already does this). Where a server does not support a request, the answer is "not available for this language". Where no server has the structure of a file, a parser (tree-sitter) gives it.

The evidence and the steps built as D10 are in [history/v0.8.md](history/v0.8.md).

## Candidates without a place in the order yet

- **Call tree with depth** (`callers <name> --depth N`): the standard callers request, repeated per level; both engines answered two levels. Named by all three models. `brief` shows one level today. Logs: 72 searches shaped `name(`.
- **`ctx <name>`**: a function body, then definition and hover for each name used in it. One model's first choice. Many requests per call.
- **Library symbol by name**: `def` and `outline` reach `.d.ts` files with a file place; by name the standard symbol search returns no dependency symbols. Logs: 47 searches into `node_modules`.
- **Add a missing import** (compiler quick fixes): standard code actions. `lsp_fix_imports` was built and removed in 0.7 (same pass rate and cost in the A/B task; tsgo's edits were not usable on a TypeScript 6 project).
- **Server results labelled by tree-sitter**: `calls <name>` (call sites grouped by argument shape), marks on references (write, call, import, type position), `cases <Type>`, `exports <file>`. Possible after step 4 brings the parser in. Rare in the logs (26 to 224 searches). Today `refs <name> --snippets` prints the source line of every use.
- **CSS variables and Tailwind hover** as extra servers, custom servers by config, and `groot server install`: only with a real case, after step 6.

## Not planned now

- **An existing tool does it:** `unused` (`knip`), `tests <name>` (`vitest related`, `jest --findRelatedTests`), `diff` (`git`, `difftastic`), `workspace` (`package.json`), lint and format fixes (`biome`, `eslint`), structural search (`ast-grep`), `check --affected` (`tsc`; workspace diagnostics are not supported by either TypeScript engine; a version built on 2026-12-17 matched `tsc` but was a partial copy of it, so the owner dropped it: `check` says that importers are not checked).
- **Only a private extension of one server has it:** the fully expanded type (`Omit<…> & X`), move one symbol to a chosen file, write or read kind across files.
- **Astro:** skipped by the owner. The Astro server could answer for `.astro` and `.ts` files, at about 500 MB. Step 1 still adds the "not checked" note.
- **Browser checks after an edit:** runtime, not code knowledge.
- **Vue and Svelte:** none in the owner's projects.
- Rare, with own analysis: `test-context`, change signature, `impact` to entry points, `path <A> <B>`.

## Still open

1. The usage day and the rescan (D10 item 8). Done by the usage scan of 2026-12-10; it continues as the D11 rescan. Original text: after the scope is built, with groot offered to the agents. Subagents make 85% of the calls, so the instructions must reach subagents.
2. Adoption and trust: no model was asked "what makes you call `groot` instead of `grep`?" and "when do you check a tool's answer again?".
3. Custom servers by config (`groot server add`) would change the locked decision in §1 ("No config file. Only env vars."). Not in step 6; it needs a real case first.

---

## How this file changes

- Use `openspec-explore` to think about vision, scope or architecture. Write the outcome here.
- When a build order is done, move it to `docs/history/` and add it to the index there. This file stays short: agents read it before every plan.
- Release notes go to `CHANGELOG.md`.
- Implementation details do not go here. They live in OpenSpec: the open changes, and `openspec/specs/` after they ship.
- Part B is the one roadmap. When a step is agreed, add it to a build order here in the same format as D11, and update "Current build order" at the top. When the roadmap changes, rewrite Part B; do not keep an old roadmap next to the new one.
