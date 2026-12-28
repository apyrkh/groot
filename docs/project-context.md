# groot — Project Context

> **Status:** 0.15.0 is published (2026-12-28), and D12 is done. 0.15.1 (two fixes for renames that missed files) is built; the owner publishes it. D13 is planned and approved; next is item 1, `faster-flow`. Item 5 (`rescan`) waits for at least 3 working days of real use.
> This file is the single source of project context for humans and agents: the vision, the locked decisions, the current build order and the roadmap. Finished plans and spike results are in [history](history/README.md), release notes in [CHANGELOG.md](../CHANGELOG.md).
> **Current build order: D13.** Part B is the roadmap after it: a proposed order, nothing in it is locked.
> A name such as A5, C8, D9 or S16 that is not in this file is a section in [history](history/README.md).
> **Judgement reset (2026-12-04):** the verdicts on groot's value from spikes S13-S18, from the D7 and D8 A/B tasks and from the session scans are provisional, not decisions. The numbers stay. Read "Judgement reset (2026-12-04)" in [history/v0.7.md](history/v0.7.md) (D9) before you use them.

---

## 0. One-liner

**Control over your code.** `groot` helps coding agents avoid mistakes in code; saving tokens is only a bonus (owner's decision, 2026-12-28; before: "low-token code navigation"). It does this with code navigation and safe refactors by a real language server.
It has one API, a command line (`groot refs <name>`), sent in a shell, backed by real language servers (changed by `shell-only`, 2026-12-10; before: sent in a shell or over MCP, "one root interface"). The MCP server is removed, and the package is `@apyrkh/groot` (before: `groot-mcp`).

### Who it is for

- **Primary users:** CLI coding agents (Claude Code, Codex CLI, Gemini CLI, Cursor agent, and others) running in a local repo.
- **Secondary users:** the humans who install it with one line (`bunx @apyrkh/groot` / `npx -y @apyrkh/groot`).

### Why it wins (positioning)

- **Works for any agent with a shell.** Claude Code's built-in `LSP` tool only works inside Claude Code; groot is a shell command that any agent can call (changed by `shell-only`, 2026-12-10; before: "works with any MCP client").
- **Knows the code.** Who uses a symbol, which tests use it, and renames and moves that update every place or refuse. An answer that may miss something says so.
- **Short answers.** Plain text, grouped and truncated with counts. Competitors return raw JSON or full source.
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
| Positioning | A shell command for agents, tested first on Claude Code (changed by `shell-only`, 2026-12-10; before: client-agnostic MCP). The main KPI is safe refactors and precise answers; tokens are second. Some extra tokens are fine when they buy precision (the user's decision, 2026-12-02, after the `ab-test` data). All capabilities stay, as commands (`mcp-sync`, 2026-12-04; before: "all tools stay"); the README opens with why people need groot, "Control over your code.", and calls token savings only a bonus; commands and details come lower. "Avoid mistakes" is the purpose, not a measured result: no numbers or promises on it (owner's decision, 2026-12-28; before: the README leads with refactors and claims token savings only where measured). A number measured on the 10 typed tools is history, not a claim. Old KPI until then: fewest tokens per answer |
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

## D13. Faster flow (agreed 2026-12-28)

The way we build groot takes too long. The owner approved items 1 and 3 on 2026-12-28, with the go to build them: no second go is needed. They change dev tools only, not what groot does: no CHANGELOG entry, no version. Item 2 changes answers of groot; its spec is ready, and the build needs the owner's go.

Baseline, from the logs of the agents that built D12 (2026-12-27 and 2026-12-28, without the time when the laptop was off):

- By step: build about 300 min, review and ship 285 min, proposals 50 min.
- By command: own scripts to compare, measure and reproduce 198 min; single test files 102 min; reading 85 min; full test runs and `verify` 82 min (70 runs); waiting in `sleep` or loops 60 min; GitHub and CI 40 min.
- `verify` takes 1 to 1.5 min alone, and took up to 6 min when agents shared the laptop. One small cleanup ran it 8 times.
- The CI job `check` takes 4 min, nearly all of it tests. The two `e2e-node` jobs take 1 min.
- The last item, `offline-test-types`, took 81 min for build and review.

Goal: about 55 min for an item of that size. This is an estimate: measure it on the next item that changes groot, and write the number here.

Rule for this build order: no test and no check is dropped, and the fresh review stays. On 2026-12-28 it found a rename that wrote 5 of 11 places.

1. `faster-flow` — the skills and CI. No OpenSpec change; branch `faster-flow`.
   - **One heavy job at a time** (skill `dev`): a full test run, a comparison of builds or a stability run never overlaps with another one, also not between two agents. Reading, planning and small edits may run next to it.
   - **Full `verify` once, before the last commit of a step that ships** (skills `dev-build` and `dev-ship`). While building: only the test files that fit the change. After a review that changed code: once more.
   - **A light path for texts** (skills `dev-build` and `dev-ship`): a change of docs, texts or comments only needs the tests that read these files, one read of the diff and CI. No review by a second agent, no comparison of builds.
   - **CI in parallel:** the job `check` becomes `static` (build, typecheck, lint, format check) and `test` with three shards: `bun run test --shard=<n>/3 --timings=<file>`, where the committed file holds the time of each test file and balances the shards. `bun run verify` stays as it is for local use. The branch has no required checks on GitHub, so job names may change.
   - Done when: the skills say this; the three shards together run as many tests as one full run, shown in the pull request; CI is green in less than 2 min.
2. `clear-answers` (needs: 1, and the owner's go) — clearer answers, from the feedback of agents on 0.15.0 (2026-12-28). OpenSpec change `clear-answers`, written on 2026-12-28; released as 0.16.0. Evidence, reproduced on 0.15.0: `refs --tests` hides a call inside a string of a test; after a rename, uses of another type look like missed places; a script is listed before the main code; `no test uses it directly; 1 use in 1 test file`; a declaration on the line of an import is not found. It is also the item that shows if the flow is faster.
   - Done when: each case has a test on both engines, and a rename is at most 10% slower.
3. `compare-builds` (needs: 1) — one script that compares two builds of groot, for the builder and the reviewer. OpenSpec change `compare-builds`, written on 2026-12-28 and ready to build. With it, the skill `dev-ship` says that the reviewer runs the script once and does not repeat the other proofs of the builder, but spends the time on new cases.
   - Done when: the script gives the numbers that the builder of `offline-test-types` measured by hand (same answers, times, stability, correctness), and both skills name it.
4. `project-review` (needs: 1, 3, and the owner's answers to the three open questions in the brief) — discovery: a review of the architecture, the tests, the checks and the way of working, and a plan to improve them. Read-only: no change in code, tests or settings, no OpenSpec change. The brief of the owner is the spec: [plans/project-review.md](plans/project-review.md). It comes after item 3 because its plan needs a proof that the product still works the same, and that script gives it.
   - Done when: the two documents that the brief names are written, and the owner has the plan. Then stop: the work needs the owner's go.
5. `rescan` (from D12; needs: at least 3 working days of real use with 0.15.0, published on 2026-12-28) — no change, a scan run: `bun bench/usage-scan.ts --since …` on the new sessions, with the same rules as the baseline. Compare with the baseline in D10 item 8 (TS script): share of navigation 11%, "several matches" lists after which the agent fell back to hand reads (47 of 109 in the scratch scan; 42 by hand and 33 nothing related of 108 in the TS script), same-file read after `outline` 53%. Done when: the numbers are written here and the next order is planned from them, including the cleanup of long-lived code.
   - **First run, 2026-12-12** (sessions from 2026-12-10T21:57Z to 2026-12-12, groot 0.10.x, one usage project, 56 agents, 1,804 tool calls). It showed where answers made agents guess or fall back to `rg`, `sed` and `cat`: `outline` gave only start lines, and in about 8 cases agents guessed the end of a symbol and read overlapping `sed` ranges; `outline` of `.tsx` files was noisy (105 entries for an 803-line component file, 170 for another; one agent cut it with `| head -40`, two switched to `--exports`), because an arrow component with typed, destructured props was not seen as a function and a style object listed every key; `groot brief A B` answered only `file not found: B`; the most common habit is `rg -n X file`, then `sed -n a,bp file` (about 360 of 518 range reads start near a line that an earlier `rg` printed). These fixes are D11 item 6. The full comparison with the baseline waits for more days of use.

Not in D13: new commands, the reminder hook and the command for tests (see "Next steps" in Part B).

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

## Next steps (agreed 2026-12-28)

Feedback from agents that use groot: it saves few tokens, but it helps them to know the code. So the next steps are about mistakes, not tokens. Each step that changes groot still gets its own proposal and "go".

1. Done (2026-12-28): 0.15.0 is published.
2. Use it in real work and count mistakes: missed uses, broken callers, tests not updated. This goes together with `rescan` (D13 item 5), after at least 3 working days of real use.
3. Try a reminder hook: it suggests `groot refs` before an agent changes or deletes a function.
4. Try the command for tests: which tests reach a function, and by which path. Needs a spike first.

## Candidates without a place in the order yet

- **Which tests reach a function, and by which path** (step 4 above; agent feedback, 2026-12-27): callers up to test entries. Needs a spike first: callbacks and tables break the path, and the answer must say where it stops.
- **A hook that suggests groot at the right moment** (step 3 above; same feedback: 3 of 87 workers used groot although the instructions name it).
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
3. Custom servers by config (`groot server add`) would change the locked decision "No config file. Only env vars." ([history/v0.1.md](history/v0.1.md)). Not in step 6; it needs a real case first.

---

## How this file changes

- Use `openspec-explore` to think about vision, scope or architecture. Write the outcome here.
- When a build order is done, move it to `docs/history/` and add it to the index there. This file stays short: agents read it before every plan.
- Release notes go to `CHANGELOG.md`.
- Implementation details do not go here. They live in OpenSpec: the open changes, and `openspec/specs/` after they ship.
- Part B is the one roadmap. When a step is agreed, add it to a build order here in the same format as D13, and update "Current build order" at the top. When the roadmap changes, rewrite Part B; do not keep an old roadmap next to the new one.
