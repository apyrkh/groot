# groot — Project Context

> **Status:** 0.15.0 is published (2026-12-28), and D12 items 1-7 are done. Item 8 (`rescan`) waits for at least 3 working days of real use.
> This file is the single source of project context for humans and agents: the vision, the locked decisions, the current build order and the roadmap. Finished plans and spike results are in [history](history/README.md), release notes in [CHANGELOG.md](../CHANGELOG.md).
> **Current build order: D12.** Part B is the roadmap after it: a proposed order, nothing in it is locked.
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

## D12. Trust — fixes from the three reviews (agreed 2026-12-27)

On 2026-12-27 three reviews (architecture, correctness, engineering excellence) read 0.14.0. The structure is clean and tests cover 96% of the lines, but `rename` and `mv` can damage code, and some answers are incomplete without a note. The owner gave the go for items 1-5 and their proposals on 2026-12-27.

Rules for this build order:

- An answer that is not complete says so. A rename that is not complete is refused.
- Each fix has a test that fails before it, on the shipped mode (one-shot).
- One version, 0.15.0, for all of D12, with one CHANGELOG section that grows with each item that changes what users see. The owner publishes once, after item 7.

1. `fix-review-base` (built 2026-12-27) — a base for the rest, no change in what groot does, so no OpenSpec change and no CHANGELOG entry. Tests run the core in one-shot mode, the mode users have; the test timeout is set once, for all files; tests with small real-time limits wait for an event; a test checks the import directions and cycles; `docs/coding-standards.md`.
2. `safe-writes` (needs: 1; built 2026-12-28) — `rename` and `mv` never leave a half-written tree and never apply an incomplete edit in silence. Evidence, reproduced on 0.14.0:
   - An interrupt during the write left 15 of 1,501 files changed and 1,486 temp files.
   - Two renames at once mixed the names in 7 of 8 runs.
   - `rename limit max` gave `Math.min(max, max)` where a parameter `max` exists.
   - Two functions of one name in one file: groot took the first with no list.
   - `mv` left `vi.mock("./math")` on the old path with no note.
   - `rename` with a place skipped a 1.1 MB file that uses the name and said "Renamed".
   - Done when: each case is refused, finished or named in the answer, with a test.
3. No silent gap in a reading command (needs: 2). Two changes: `source-scanner` (built 2026-12-28) is about how groot reads one file, the last piece of evidence here; `honest-answers-2` (built 2026-12-28) is about what groot searched. Evidence: `refs` says "no references found" for a default export or a renamed export that another package imports; `brief` and `impl` drop the "not searched" note of `refs`; code in a tracked folder `build` "does not exist"; a repo that mixes TS 6 and TS 7 configs fails on every run with "run the command again"; outside git, sibling packages are not searched and nothing says so; files that cannot be read are dropped; "still loading" is never said for the default engine; `outline --exports` says "no exports" after a regex with a backtick.
   - Done when: each case gives the right answer or a note, with a test.
4. `test-all-forms` (needs: 3; built 2026-12-28) — `outline`, `at` and `grep` know every test call, whatever its callback: wrapped (`test("x", wrap(() => {}))`), named, or none (`it.todo("x")`). The range is the whole call. Added by the owner on 2026-12-28: `refs <name> --tests`, and `at` answers for a line outside every symbol. Evidence: in a usage project whole test files look empty.
   - Done when: on the test files of a real project the entries equal the test calls that the TypeScript parser finds.
5. The end of the long-lived server (needs: 4). Two changes: `one-shot-cleanup` (built 2026-12-28) changes what runs; `repo-tidy` (built 2026-12-28) changes names, places and texts of the repo and `spikes/`; the git tags come after its merge. Remove what only a long-lived server needed: idle stop, server limits, memory numbers, the list of running servers, the second set of limits and texts, the restart wait. The cancel path of `rename` and `mv` stays: a signal uses it (item 2). Stale specs, `spikes/` and old names with it, where it is safe. Git tags for the published versions 0.10.0 to 0.14.0.
   - Done when: no code path needs a long-lived process, the specs say what the code does, `bun run verify` is green.
6. `release-fixes` (needs: 5; built 2026-12-28) — what the acceptance test of 0.15.0 on real projects found. Approved by the owner on 2026-12-28. Evidence: a rename of a class writes `const { Boom: Crash } = lib` where `{ Crash: Boom }` is right; `mv` misses paths with a query and paths to stylesheets, and lists correct ones; `impl T` counts `const r: T[] = []`.
   - Done when: each case has a test, and renames and moves on two real projects add no type error. On 2026-12-28 a few renames of a property or an export still added some: TypeScript does not link a string key (`row[key]`) or an object without a type to the property, on 0.14.0 too.
7. `offline-test-types` (needs: 6; built 2026-12-28) — groot never starts npm, and files that no loaded config owns get their real types. Evidence: for a test file outside `tsconfig.json` the TypeScript server runs `npm install` in the background, and the same `rename` gave 368 or 351 edits; with the types installed, 4 of 7 edits in every run, and `check` prints `Cannot find module 'bun:test'`. Approved by the owner on 2026-12-28.
   - Done when: a test with a fake `npm` proves that it is never called, and renames in projects with a separate test config are complete and the same each time, on both engines.
8. `rescan` (needs: 1-7 published, and at least 3 working days of real use with the new version) — no change, a scan run: `bun bench/usage-scan.ts --since …` on the new sessions, with the same rules as the baseline. Compare with the baseline in D10 item 8 (TS script): share of navigation 11%, "several matches" lists after which the agent fell back to hand reads (47 of 109 in the scratch scan; 42 by hand and 33 nothing related of 108 in the TS script), same-file read after `outline` 53%. Done when: the numbers are written here and the next order is planned from them, including the cleanup of long-lived code.
   - **First run, 2026-12-12** (sessions from 2026-12-10T21:57Z to 2026-12-12, groot 0.10.x, one usage project, 56 agents, 1,804 tool calls). It showed where answers made agents guess or fall back to `rg`, `sed` and `cat`: `outline` gave only start lines, and in about 8 cases agents guessed the end of a symbol and read overlapping `sed` ranges; `outline` of `.tsx` files was noisy (105 entries for an 803-line component file, 170 for another; one agent cut it with `| head -40`, two switched to `--exports`), because an arrow component with typed, destructured props was not seen as a function and a style object listed every key; `groot brief A B` answered only `file not found: B`; the most common habit is `rg -n X file`, then `sed -n a,bp file` (about 360 of 518 range reads start near a line that an earlier `rg` printed). These fixes are item 6. The full comparison with the baseline waits for more days of use.

Not in D12: new commands, a daemon, "which tests reach this function" and a hook that suggests groot (ideas from agent feedback of 2026-12-27, see "Candidates").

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
2. Use it in real work and count mistakes: missed uses, broken callers, tests not updated. This goes together with `rescan` (D12 item 8), after at least 3 working days of real use.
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
- Part B is the one roadmap. When a step is agreed, add it to a build order here in the same format as D12, and update "Current build order" at the top. When the roadmap changes, rewrite Part B; do not keep an old roadmap next to the new one.
